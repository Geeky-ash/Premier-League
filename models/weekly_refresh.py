"""Weekly refresh of the real Premier League data and the models trained on it.

Steps:
  1. Back up every file this job writes.
  2. Download the latest real match results (football-data.co.uk) and player tables
     (transfermarkt-datasets). Either source falls back to its cached copy if it is unreachable.
  3. Check the new data: no source may lose rows, seasons or its latest date.
  4. If nothing changed upstream, restore the backup and stop (nothing to commit).
  5. Rebuild the processed datasets and retrain the match, transfer-value and scouting models.
  6. Gate the new models on held-out metrics and against the models they replace.
  7. Save everything and write data/processed/refresh_report.json, or restore the backup on any failure.

Usage:
  python -m models.weekly_refresh                    # full refresh
  python -m models.weekly_refresh --dry-run          # run every step, then restore all files
  python -m models.weekly_refresh --force-retrain    # retrain even when no new data arrived
  python -m models.weekly_refresh --summary-file "$GITHUB_STEP_SUMMARY"

Exit codes: 0 = refreshed or nothing new, 1 = rejected (all files restored).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import logging
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import joblib
import pandas as pd

from data_ingestion.clean_pipeline import (
    CLEANED_PLAYERS_PATH,
    OPPOSITION_PATH,
    PLAYER_MATCH_LOGS_PATH,
    PLAYER_SEASONS_PATH,
    build_real_player_datasets,
)
from data_ingestion.fetch_real_matches import (
    PROCESSED_REAL_PATH,
    RAW_REAL_PATH,
    fetch_or_load_real_pl_matches,
)
from data_ingestion.fetch_real_players import RAW_PATHS as PLAYER_RAW_PATHS
from data_ingestion.fetch_real_players import fetch_or_load_real_player_tables
from models.train_match_model import REAL_MODEL_OUTPUT_PATH, save_real_match_bundle, train_real_match_model
from models.train_scouting_model import MODEL_OUTPUT_PATH as SCOUTING_MODEL_PATH
from models.train_scouting_model import save_scouting_bundle, train_scouting_model
from models.train_transfer_model import MODEL_OUTPUT_PATH as TRANSFER_MODEL_PATH
from models.train_transfer_model import save_transfer_bundle, train_transfer_model

logger = logging.getLogger("weekly_refresh")

PROJECT_ROOT = Path(__file__).resolve().parent.parent
REPORT_PATH = PROJECT_ROOT / "data" / "processed" / "refresh_report.json"

RAW_FILES: List[Path] = [RAW_REAL_PATH, *PLAYER_RAW_PATHS.values()]
OUTPUT_FILES: List[Path] = [
    *RAW_FILES,
    PROCESSED_REAL_PATH,
    PLAYER_SEASONS_PATH,
    CLEANED_PLAYERS_PATH,
    PLAYER_MATCH_LOGS_PATH,
    OPPOSITION_PATH,
    REAL_MODEL_OUTPUT_PATH,
    TRANSFER_MODEL_PATH,
    SCOUTING_MODEL_PATH,
    REPORT_PATH,
]

# Absolute gates for the real match model. A uniform 1/3 guess scores log-loss 1.0986; the first
# real-data run scored 46.9% accuracy and log-loss 1.033 on the 2025/26-2026/27 test seasons.
MATCH_GATES: Dict[str, float] = {"max_test_log_loss": 1.08, "min_test_accuracy": 0.42}

# How much worse than the model being replaced a new model may score before the refresh is rejected.
# The match test window grows every week, so it gets a small tolerance; player test seasons are fixed.
REGRESSION_TOLERANCE: Dict[str, float] = {
    "match_log_loss": 0.03,  # absolute
    "transfer_mae_ratio": 1.15,  # new MAE may be at most 15% higher
    "scouting_silhouette": 0.05,  # absolute drop
}

# A re-download may legitimately drop a few player rows (upstream de-duplication), never many.
MIN_PLAYER_ROWS_RATIO = 0.98


class RefreshRejected(Exception):
    """Raised when new data or a retrained model fails a check; every file is restored."""


# --------------------------------------------------------------------------------------------
# Backup / restore
# --------------------------------------------------------------------------------------------


class FileBackup:
    """Copies the output files aside so a rejected or dry run leaves the working tree untouched."""

    def __init__(self, paths: List[Path]) -> None:
        self.paths = paths
        self.dir = Path(tempfile.mkdtemp(prefix="pl_refresh_backup_"))
        self.existed: Dict[Path, bool] = {}
        for i, path in enumerate(paths):
            self.existed[path] = path.exists()
            if path.exists():
                shutil.copy2(path, self.dir / f"{i}_{path.name}")

    def restore(self) -> None:
        for i, path in enumerate(self.paths):
            if self.existed[path]:
                shutil.copy2(self.dir / f"{i}_{path.name}", path)
            elif path.exists():
                path.unlink()

    def discard(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)


def _sha256(path: Path) -> Optional[str]:
    if not path.exists():
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()


# --------------------------------------------------------------------------------------------
# Data snapshots and checks
# --------------------------------------------------------------------------------------------


def _match_stats(df: Optional[pd.DataFrame]) -> Dict[str, Any]:
    if df is None or df.empty:
        return {"rows": 0, "latest_match": None, "seasons": []}
    return {
        "rows": int(len(df)),
        "latest_match": pd.to_datetime(df["Date_dt"]).max().strftime("%Y-%m-%d"),
        "seasons": sorted(df["Season"].astype(str).unique().tolist()),
    }


def _player_stats(tables: Optional[Dict[str, pd.DataFrame]]) -> Dict[str, Any]:
    if not tables:
        return {"rows": {}, "latest_appearance": None}
    apps = tables.get("appearances")
    latest = None
    if apps is not None and not apps.empty:
        latest = pd.to_datetime(apps["date"], errors="coerce").max().strftime("%Y-%m-%d")
    return {"rows": {name: int(len(df)) for name, df in tables.items()}, "latest_appearance": latest}


def _cached_match_df() -> Optional[pd.DataFrame]:
    if not RAW_REAL_PATH.exists():
        return None
    return fetch_or_load_real_pl_matches(force_refresh=False)


def _cached_player_tables() -> Optional[Dict[str, pd.DataFrame]]:
    if not all(p.exists() for p in PLAYER_RAW_PATHS.values()):
        return None
    return {name: pd.read_csv(path) for name, path in PLAYER_RAW_PATHS.items()}


def check_match_data(before: Dict[str, Any], after: Dict[str, Any], df: pd.DataFrame) -> List[str]:
    """Problems with the new match results compared with the cached copy (empty = OK)."""
    problems = []
    if after["rows"] < before["rows"]:
        problems.append(f"match rows dropped from {before['rows']} to {after['rows']}")
    missing = sorted(set(before["seasons"]) - set(after["seasons"]))
    if missing:
        problems.append(f"match seasons disappeared: {missing}")
    if before["latest_match"] and after["latest_match"] and after["latest_match"] < before["latest_match"]:
        problems.append(f"latest match went back from {before['latest_match']} to {after['latest_match']}")
    dupes = int(df.duplicated(subset=["Date_dt", "HomeTeam", "AwayTeam"]).sum())
    if dupes:
        problems.append(f"{dupes} duplicate match rows")
    return problems


def check_player_data(before: Dict[str, Any], after: Dict[str, Any]) -> List[str]:
    """Problems with the new player tables compared with the cached copy (empty = OK)."""
    problems = []
    for name, old_rows in before["rows"].items():
        new_rows = after["rows"].get(name, 0)
        if new_rows < old_rows * MIN_PLAYER_ROWS_RATIO:
            problems.append(f"player table '{name}' shrank from {old_rows} to {new_rows} rows")
    old_latest, new_latest = before["latest_appearance"], after["latest_appearance"]
    if old_latest and new_latest and new_latest < old_latest:
        problems.append(f"latest appearance went back from {old_latest} to {new_latest}")
    return problems


# --------------------------------------------------------------------------------------------
# Model gates
# --------------------------------------------------------------------------------------------


def _load_previous_metrics() -> Dict[str, Optional[Dict[str, Any]]]:
    def _load(path: Path, key: str) -> Optional[Dict[str, Any]]:
        try:
            return joblib.load(path).get(key)
        except Exception:  # missing or unreadable bundle: nothing to compare against
            return None

    return {
        "match": _load(REAL_MODEL_OUTPUT_PATH, "backtest_metrics"),
        "transfer": _load(TRANSFER_MODEL_PATH, "metrics"),
        "scouting": _load(SCOUTING_MODEL_PATH, "metrics"),
    }


def check_model_gates(new: Dict[str, Dict[str, Any]], previous: Dict[str, Optional[Dict[str, Any]]]) -> List[str]:
    """Absolute and regression gates (the transfer and scouting trainers apply their own absolute gates)."""
    problems = []
    match = new["match"]
    if match["test_log_loss"] > MATCH_GATES["max_test_log_loss"]:
        problems.append(f"match test log-loss {match['test_log_loss']:.4f} > {MATCH_GATES['max_test_log_loss']}")
    if match["test_accuracy"] < MATCH_GATES["min_test_accuracy"]:
        problems.append(f"match test accuracy {match['test_accuracy']:.3f} < {MATCH_GATES['min_test_accuracy']}")

    prev_match = previous.get("match")
    if prev_match and "test_log_loss" in prev_match:
        limit = prev_match["test_log_loss"] + REGRESSION_TOLERANCE["match_log_loss"]
        if match["test_log_loss"] > limit:
            problems.append(
                f"match test log-loss regressed: {match['test_log_loss']:.4f} vs previous {prev_match['test_log_loss']:.4f}"
            )

    prev_transfer = previous.get("transfer")
    if prev_transfer and "test_mae" in prev_transfer:
        limit = prev_transfer["test_mae"] * REGRESSION_TOLERANCE["transfer_mae_ratio"]
        if new["transfer"]["test_mae"] > limit:
            problems.append(
                f"transfer test MAE regressed: {new['transfer']['test_mae']:.2f}M vs previous {prev_transfer['test_mae']:.2f}M"
            )

    prev_scouting = previous.get("scouting")
    if prev_scouting and "silhouette_score" in prev_scouting:
        limit = prev_scouting["silhouette_score"] - REGRESSION_TOLERANCE["scouting_silhouette"]
        if new["scouting"]["silhouette_score"] < limit:
            problems.append(
                f"scouting silhouette regressed: {new['scouting']['silhouette_score']:.3f} "
                f"vs previous {prev_scouting['silhouette_score']:.3f}"
            )
    return problems


# --------------------------------------------------------------------------------------------
# Report
# --------------------------------------------------------------------------------------------


def _model_summary(match: Dict[str, Any], transfer: Dict[str, Any], scouting: Dict[str, Any]) -> Dict[str, Any]:
    market = match.get("market_comparison", {})
    return {
        "match": {
            "test_period": match.get("test_period"),
            "test_matches": match.get("test_matches"),
            "test_accuracy": match.get("test_accuracy"),
            "test_log_loss": match.get("test_log_loss"),
            "market_log_loss": market.get("market_log_loss"),
            "market_accuracy_pct": market.get("market_accuracy_pct"),
        },
        "transfer": {
            "test_seasons": transfer.get("test_seasons"),
            "test_mae": transfer.get("test_mae"),
            "test_r2": transfer.get("test_r2"),
            "baseline_test_mae": transfer.get("baseline_test_mae"),
        },
        "scouting": {
            "test_season": scouting.get("test_season"),
            "silhouette_score": scouting.get("silhouette_score"),
            "n_clusters": scouting.get("n_clusters"),
        },
    }


def render_summary(report: Dict[str, Any]) -> str:
    """Markdown summary for the console and the GitHub Actions job page."""
    lines = [f"## Weekly data refresh: {report['status'].replace('_', ' ')}", ""]
    if report.get("dry_run"):
        lines += ["_Dry run: every file was restored afterwards._", ""]
    m_before = report["data"]["matches"]["before"]
    m_after = report["data"]["matches"].get("after", {"rows": "n/a", "latest_match": "n/a"})
    p_before = report["data"]["players"]["before"]
    p_after = report["data"]["players"].get("after", {"rows": {}, "latest_appearance": "n/a"})
    lines += [
        "| Source | Before | After |",
        "|---|---|---|",
        f"| Match results (rows) | {m_before['rows']} | {m_after['rows']} |",
        f"| Latest match | {m_before['latest_match']} | {m_after['latest_match']} |",
        f"| Player appearances (rows) | {p_before['rows'].get('appearances', 0)} | {p_after['rows'].get('appearances', 0)} |",
        f"| Latest appearance | {p_before['latest_appearance']} | {p_after['latest_appearance']} |",
        "",
    ]
    models = report.get("models")
    if models:
        mm, tm, sm = models["match"], models["transfer"], models["scouting"]
        lines += [
            "| Model | Held-out result |",
            "|---|---|",
            f"| Match outcome ({mm['test_period']}) | accuracy {mm['test_accuracy']:.3f}, log-loss {mm['test_log_loss']:.4f} "
            f"(bookmakers {mm['market_log_loss']}) |",
            f"| Transfer value ({tm['test_seasons']}) | MAE €{tm['test_mae']:.2f}M, R² {tm['test_r2']:.3f} |",
            f"| Scouting clusters ({sm['test_season']}) | silhouette {sm['silhouette_score']:.3f}, k={sm['n_clusters']} |",
            "",
        ]
    if report.get("problems"):
        lines += ["**Rejected:**", ""] + [f"- {p}" for p in report["problems"]] + [""]
    return "\n".join(lines)


# --------------------------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------------------------


def run_refresh(dry_run: bool = False, force_retrain: bool = False) -> Dict[str, Any]:
    started = datetime.now(timezone.utc)
    backup = FileBackup(OUTPUT_FILES)
    raw_hashes_before = {str(p): _sha256(p) for p in RAW_FILES}

    match_before = _match_stats(_cached_match_df())
    players_before = _player_stats(_cached_player_tables())
    previous_metrics = _load_previous_metrics()

    report: Dict[str, Any] = {
        "refreshed_at": started.isoformat(timespec="seconds"),
        "dry_run": dry_run,
        "status": "running",
        "data": {"matches": {"before": match_before}, "players": {"before": players_before}},
        "problems": [],
    }

    try:
        logger.info("Downloading real match results ...")
        matches = fetch_or_load_real_pl_matches(force_refresh=True)
        logger.info("Downloading real player tables ...")
        tables = fetch_or_load_real_player_tables(force_refresh=True)

        match_after = _match_stats(matches)
        players_after = _player_stats(tables)
        report["data"]["matches"]["after"] = match_after
        report["data"]["players"]["after"] = players_after

        problems = check_match_data(match_before, match_after, matches) + check_player_data(players_before, players_after)
        if problems:
            raise RefreshRejected("; ".join(problems))

        changed = [Path(p).name for p, h in raw_hashes_before.items() if _sha256(Path(p)) != h]
        report["data"]["changed_files"] = changed
        if not changed and not force_retrain:
            report["status"] = "no_new_data"
            backup.restore()
            return report

        logger.info("Rebuilding processed datasets ...")
        build_real_player_datasets(force_refresh=False)

        logger.info("Retraining the real match model ...")
        match_bundle = train_real_match_model(force_refresh=False)
        logger.info("Retraining the transfer value model ...")
        transfer_pipeline, transfer_metrics = train_transfer_model()
        logger.info("Retraining the scouting model ...")
        kmeans, scaler, pca, annotated, scouting_metrics = train_scouting_model()

        new_metrics = {
            "match": match_bundle["backtest_metrics"],
            "transfer": transfer_metrics,
            "scouting": scouting_metrics,
        }
        report["models"] = _model_summary(new_metrics["match"], transfer_metrics, scouting_metrics)
        report["previous_models"] = (
            _model_summary(previous_metrics["match"], previous_metrics["transfer"], previous_metrics["scouting"])
            if all(previous_metrics.values())
            else None
        )

        problems = check_model_gates(new_metrics, previous_metrics)
        if problems:
            raise RefreshRejected("; ".join(problems))

        if dry_run:
            report["status"] = "updated"
            backup.restore()
            return report

        save_real_match_bundle(match_bundle)
        save_transfer_bundle(transfer_pipeline, transfer_metrics)
        save_scouting_bundle(kmeans, scaler, pca, annotated, scouting_metrics)
        for path in (REAL_MODEL_OUTPUT_PATH, TRANSFER_MODEL_PATH, SCOUTING_MODEL_PATH):
            if not path.exists() or datetime.fromtimestamp(path.stat().st_mtime, timezone.utc) < started:
                raise RefreshRejected(f"model bundle was not written: {path}")

        report["status"] = "updated"
        REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
        REPORT_PATH.write_text(json.dumps(report, indent=2, default=str), encoding="utf-8")
        return report

    except Exception as exc:
        backup.restore()
        report["status"] = "rejected"
        if isinstance(exc, RefreshRejected):
            report["problems"] = str(exc).split("; ")
        else:
            logger.exception("Refresh failed")
            report["problems"] = [f"{type(exc).__name__}: {exc}"]
        return report
    finally:
        backup.discard()


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--dry-run", action="store_true", help="run every step, then restore all files")
    parser.add_argument("--force-retrain", action="store_true", help="retrain even when no new data arrived")
    parser.add_argument("--summary-file", type=Path, help="append a Markdown summary to this file")
    args = parser.parse_args(argv)

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")  # Windows consoles cannot print every symbol
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    report = run_refresh(dry_run=args.dry_run, force_retrain=args.force_retrain)
    summary = render_summary(report)
    print(summary)
    if args.summary_file:
        with open(args.summary_file, "a", encoding="utf-8") as f:
            f.write(summary + "\n")
    return 1 if report["status"] == "rejected" else 0


if __name__ == "__main__":
    sys.exit(main())
