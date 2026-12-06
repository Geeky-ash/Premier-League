"""Real Historical Premier League Data Ingestion & Chronological Feature Engineering.

Fetches multi-season official match CSVs (2019/20 - 2026/27) from football-data.co.uk,
caches them locally in data/raw/real_pl_matches.csv, and computes strictly chronological
pre-match features (Elo, venue Elo, EMA shots/SoT/goals, Last-5 form, season PPG, referee
strictness) with zero future leakage.
"""

import io
import logging
import urllib.request
from datetime import date
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
RAW_REAL_PATH = PROJECT_ROOT / "data" / "raw" / "real_pl_matches.csv"
PROCESSED_REAL_PATH = PROJECT_ROOT / "data" / "processed" / "cleaned_matches_real.csv"

FIRST_SEASON_START_YEAR = 2019  # 2019/20, matching the real player data


def season_codes(today: Optional[date] = None) -> List[str]:
    """football-data.co.uk season codes ("1920", "2021", ...) up to the season in progress.

    A new season's file appears in July, so from July onwards the current year starts a season.
    """
    today = today or date.today()
    last_start = today.year if today.month >= 7 else today.year - 1
    return [f"{y % 100:02d}{(y + 1) % 100:02d}" for y in range(FIRST_SEASON_START_YEAR, last_start + 1)]


SEASONS = season_codes()

REAL_TEAM_ALIASES: Dict[str, str] = {
    "man city": "manchester city",
    "manchester city": "manchester city",
    "man united": "manchester united",
    "man utd": "manchester united",
    "manchester united": "manchester united",
    "tottenham": "tottenham",
    "tottenham hotspur": "tottenham",
    "spurs": "tottenham",
    "nott'm forest": "nottingham forest",
    "nott m forest": "nottingham forest",
    "nottingham forest": "nottingham forest",
    "newcastle": "newcastle",
    "newcastle united": "newcastle",
    "wolves": "wolverhampton wanderers",
    "wolverhampton wanderers": "wolverhampton wanderers",
    "brighton": "brighton",
    "brighton & hove albion": "brighton",
    "brighton and hove albion": "brighton",
    "west ham": "west ham",
    "west ham united": "west ham",
    "ipswich": "ipswich town",
    "ipswich town": "ipswich town",
    "leicester": "leicester city",
    "leicester city": "leicester city",
    "leeds": "leeds united",
    "leeds united": "leeds united",
    "sheffield united": "sheffield united",
    "sheff utd": "sheffield united",
    "luton": "luton town",
    "luton town": "luton town",
    "norwich": "norwich city",
    "norwich city": "norwich city",
    "west brom": "west bromwich albion",
}

REAL_MODEL_FEATURES: List[str] = [
    "elo_diff",
    "venue_elo_diff",
    "season_ppg_diff",
    "season_gd_diff",
    "home_form_points_last_5",
    "away_form_points_last_5",
    "form_difference",
    "venue_form_diff",
    "home_shots",
    "away_shots",
    "shot_difference",
    "shots_against_diff",
    "sot_net_diff",
    "gf_ema_diff",
    "ga_ema_diff",
    "home_possession",
    "possession_difference",
    "rest_diff",
    "referee_yellows_per_game",
]


def canonical_real_team(name: str) -> str:
    """Normalizes club display names between ESPN, dataset, and football-data.co.uk."""
    cleaned = " ".join((name or "").lower().replace("-", " ").split()).strip()
    if cleaned in REAL_TEAM_ALIASES:
        return REAL_TEAM_ALIASES[cleaned]
    for suffix in (" fc", " afc", " hotspur"):
        if cleaned.endswith(suffix):
            cleaned = cleaned[: -len(suffix)].strip()
    return REAL_TEAM_ALIASES.get(cleaned, cleaned)


def _clean_raw_season(df_yr: pd.DataFrame, season: str) -> pd.DataFrame:
    df_yr = df_yr.copy()
    df_yr["Season"] = season
    df_yr = df_yr.dropna(subset=["HomeTeam", "AwayTeam", "FTHG", "FTAG", "FTR", "HS", "AS", "HST", "AST"])
    df_yr["Date_dt"] = pd.to_datetime(df_yr["Date"], dayfirst=True, errors="coerce")
    return df_yr.dropna(subset=["Date_dt"])


def _load_cached_raw() -> Optional[pd.DataFrame]:
    if not RAW_REAL_PATH.exists():
        return None
    df = pd.read_csv(RAW_REAL_PATH)
    df["Season"] = df["Season"].astype(str).str.zfill(4)
    df["Date_dt"] = pd.to_datetime(df["Date_dt"], errors="coerce")
    return df.dropna(subset=["Date_dt"]).sort_values(["Date_dt", "Season"]).reset_index(drop=True)


def fetch_or_load_real_pl_matches(force_refresh: bool = False) -> pd.DataFrame:
    """Downloads real multi-season Premier League fixtures or falls back cleanly to local CSV cache."""
    RAW_REAL_PATH.parent.mkdir(parents=True, exist_ok=True)
    if RAW_REAL_PATH.exists() and not force_refresh:
        return _load_cached_raw()

    cached = _load_cached_raw()
    cached_by_season = {str(k): g for k, g in cached.groupby("Season")} if cached is not None else {}

    dfs: List[pd.DataFrame] = []
    downloaded = 0
    for yr in season_codes():
        url = f"https://www.football-data.co.uk/mmz4281/{yr}/E0.csv"
        fresh: Optional[pd.DataFrame] = None
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "PlayerStatsAnalytics/2.6"})
            with urllib.request.urlopen(req, timeout=15) as r:
                txt = r.read().decode("utf-8", errors="ignore")
            fresh = _clean_raw_season(pd.read_csv(io.StringIO(txt)), yr)
        except Exception as exc:
            logger.warning("Could not fetch real PL season %s: %s", yr, exc)

        old = cached_by_season.get(yr)
        if fresh is not None and (old is None or len(fresh) >= len(old)):
            dfs.append(fresh)
            downloaded += 1
        elif old is not None:
            # Never let a failed or truncated download shrink a season we already have.
            if fresh is not None:
                logger.warning("Season %s download has %d rows < cached %d; keeping cache", yr, len(fresh), len(old))
            dfs.append(old)

    if downloaded:
        raw = pd.concat(dfs, ignore_index=True)
        raw = raw.sort_values(["Date_dt", "Season"]).reset_index(drop=True)
        raw.to_csv(RAW_REAL_PATH, index=False)
        return raw

    if cached is not None:
        return cached

    raise RuntimeError("Real Premier League dataset unavailable online and no cached real_pl_matches.csv found.")


def _ema(arr: List[Dict[str, float]], key: str, span: int = 8, default: float = 1.2) -> float:
    if not arr:
        return default
    vals = [x[key] for x in arr[-22:]]
    alpha = 2.0 / (span + 1.0)
    val = vals[0]
    for v in vals[1:]:
        val = alpha * v + (1.0 - alpha) * val
    return float(val)


def _pts_last_n(arr: List[Dict[str, float]], n: int = 5) -> float:
    sub = arr[-n:]
    if not sub:
        return 7.0
    return float(sum(x["pts"] for x in sub)) * (5.0 / len(sub))


def build_real_feature_table_and_snapshots(
    raw_df: Optional[pd.DataFrame] = None,
) -> Tuple[pd.DataFrame, Dict[str, Dict[str, float]]]:
    """Computes strictly chronological pre-match features and latest team snapshots."""
    raw = raw_df if raw_df is not None else fetch_or_load_real_pl_matches()
    raw = raw.copy()
    raw["Season"] = raw["Season"].astype(str)
    raw["Date_dt"] = pd.to_datetime(raw["Date_dt"], errors="coerce")
    raw = raw.dropna(subset=["Date_dt"]).sort_values(["Date_dt", "Season"]).reset_index(drop=True)

    elo: Dict[str, float] = {}
    elo_home: Dict[str, float] = {}
    elo_away: Dict[str, float] = {}
    hist: Dict[str, List[Dict[str, float]]] = {}
    hist_home: Dict[str, List[Dict[str, float]]] = {}
    hist_away: Dict[str, List[Dict[str, float]]] = {}
    season_tbl: Dict[Tuple[str, str], Dict[str, float]] = {}
    last_dt: Dict[str, pd.Timestamp] = {}
    ref_hist: Dict[str, List[float]] = {}

    rows: List[Dict[str, Any]] = []
    prev_season: Optional[str] = None
    latest_season = str(raw["Season"].iloc[-1])

    for _, r in raw.iterrows():
        season = str(r["Season"])
        if prev_season is not None and season != prev_season:
            for k in list(elo.keys()):
                elo[k] = 1500.0 + 0.72 * (elo[k] - 1500.0)
                elo_home[k] = 1500.0 + 0.70 * (elo_home.get(k, 1500.0) - 1500.0)
                elo_away[k] = 1500.0 + 0.70 * (elo_away.get(k, 1500.0) - 1500.0)
        prev_season = season

        ht = canonical_real_team(str(r["HomeTeam"]))
        at = canonical_real_team(str(r["AwayTeam"]))
        dt = r["Date_dt"]

        eh = elo.get(ht, 1500.0)
        ea = elo.get(at, 1500.0)
        ehh = elo_home.get(ht, eh)
        eaa = elo_away.get(at, ea)

        hh = hist.get(ht, [])
        ah = hist.get(at, [])
        hhv = hist_home.get(ht, [])
        ahv = hist_away.get(at, [])
        sh_s = season_tbl.get((season, ht), {"mp": 0.0, "pts": 0.0, "gf": 0.0, "ga": 0.0})
        sa_s = season_tbl.get((season, at), {"mp": 0.0, "pts": 0.0, "gf": 0.0, "ga": 0.0})

        h_ppg = sh_s["pts"] / max(1.0, sh_s["mp"]) if sh_s["mp"] >= 3 else _pts_last_n(hh, 10) / 5.0
        a_ppg = sa_s["pts"] / max(1.0, sa_s["mp"]) if sa_s["mp"] >= 3 else _pts_last_n(ah, 10) / 5.0
        h_gd_pg = (sh_s["gf"] - sh_s["ga"]) / max(1.0, sh_s["mp"]) if sh_s["mp"] >= 3 else 0.0
        a_gd_pg = (sa_s["gf"] - sa_s["ga"]) / max(1.0, sa_s["mp"]) if sa_s["mp"] >= 3 else 0.0

        h_rest = min(14.0, float((dt - last_dt[ht]).days)) if ht in last_dt else 7.0
        a_rest = min(14.0, float((dt - last_dt[at]).days)) if at in last_dt else 7.0

        h_sh = _ema(hh, "sh", 8, 12.5)
        a_sh = _ema(ah, "sh", 8, 11.5)
        h_sha = _ema(hh, "sa", 8, 11.5)
        a_sha = _ema(ah, "sa", 8, 12.5)
        h_sot = _ema(hh, "sot", 8, 4.5)
        a_sot = _ema(ah, "sot", 8, 4.0)
        h_sota = _ema(hh, "sota", 8, 4.0)
        a_sota = _ema(ah, "sota", 8, 4.5)

        h_share = h_sh / max(1.0, h_sh + h_sha)
        a_share = a_sh / max(1.0, a_sh + a_sha)
        h_pos = max(30.0, min(72.0, 50.0 + (h_share - a_share) * 35.0 + (eh + 50.0 - ea) * 0.02))
        ref_yc = float(np.mean(ref_hist.get(str(r.get("Referee", "Unknown")), [3.9])[-25:]))

        h_f5 = _pts_last_n(hh, 5)
        a_f5 = _pts_last_n(ah, 5)
        h_vf5 = _pts_last_n(hhv, 5)
        a_vf5 = _pts_last_n(ahv, 5)

        if len(hh) >= 5 and len(ah) >= 5:
            rows.append({
                "Season": season,
                "Date": dt.strftime("%Y-%m-%d"),
                "home_team": str(r["HomeTeam"]),
                "away_team": str(r["AwayTeam"]),
                "FTR": str(r["FTR"]),
                "elo_diff": eh + 48.0 - ea,
                "venue_elo_diff": ehh + 42.0 - eaa,
                "season_ppg_diff": h_ppg - a_ppg,
                "season_gd_diff": h_gd_pg - a_gd_pg,
                "home_form_points_last_5": h_f5,
                "away_form_points_last_5": a_f5,
                "form_difference": h_f5 - a_f5,
                "home_venue_form5": h_vf5,
                "away_venue_form5": a_vf5,
                "venue_form_diff": h_vf5 - a_vf5,
                "home_shots": h_sh,
                "away_shots": a_sh,
                "shot_difference": h_sh - a_sh,
                "shots_against_diff": a_sha - h_sha,
                "sot_net_diff": (h_sot - h_sota) - (a_sot - a_sota),
                "gf_ema_diff": _ema(hh, "gf", 8, 1.4) - _ema(ah, "gf", 8, 1.2),
                "ga_ema_diff": _ema(ah, "ga", 8, 1.4) - _ema(hh, "ga", 8, 1.2),
                "home_possession": h_pos,
                "possession_difference": 2.0 * h_pos - 100.0,
                "rest_diff": h_rest - a_rest,
                "referee_yellows_per_game": ref_yc,
                "B365H": r.get("B365H", np.nan),
                "B365D": r.get("B365D", np.nan),
                "B365A": r.get("B365A", np.nan),
                # Average closing odds across bookmakers: market benchmark only, never a model feature
                "AvgCH": r.get("AvgCH", np.nan),
                "AvgCD": r.get("AvgCD", np.nan),
                "AvgCA": r.get("AvgCA", np.nan),
            })

        # Post-match rolling & Elo updates
        hg, ag = float(r["FTHG"]), float(r["FTAG"])
        res = str(r["FTR"])
        act_h = 1.0 if res == "H" else (0.5 if res == "D" else 0.0)
        exp_h = 1.0 / (1.0 + 10.0 ** ((ea - (eh + 48.0)) / 400.0))
        k = 22.0 * (1.0 + 0.35 * max(0.0, abs(hg - ag) - 1.0))
        elo[ht] = eh + k * (act_h - exp_h)
        elo[at] = ea + k * ((1.0 - act_h) - (1.0 - exp_h))
        elo_home[ht] = ehh + 18.0 * (act_h - exp_h)
        elo_away[at] = eaa + 18.0 * ((1.0 - act_h) - (1.0 - exp_h))

        h_rec = {
            "gf": hg,
            "ga": ag,
            "pts": 3.0 if res == "H" else (1.0 if res == "D" else 0.0),
            "sh": float(r["HS"]),
            "sa": float(r["AS"]),
            "sot": float(r["HST"]),
            "sota": float(r["AST"]),
        }
        a_rec = {
            "gf": ag,
            "ga": hg,
            "pts": 3.0 if res == "A" else (1.0 if res == "D" else 0.0),
            "sh": float(r["AS"]),
            "sa": float(r["HS"]),
            "sot": float(r["AST"]),
            "sota": float(r["HST"]),
        }
        hist.setdefault(ht, []).append(h_rec)
        hist.setdefault(at, []).append(a_rec)
        hist_home.setdefault(ht, []).append(h_rec)
        hist_away.setdefault(at, []).append(a_rec)

        sh_s["mp"] += 1.0
        sh_s["pts"] += h_rec["pts"]
        sh_s["gf"] += hg
        sh_s["ga"] += ag
        season_tbl[(season, ht)] = sh_s

        sa_s["mp"] += 1.0
        sa_s["pts"] += a_rec["pts"]
        sa_s["gf"] += ag
        sa_s["ga"] += hg
        season_tbl[(season, at)] = sa_s

        last_dt[ht] = dt
        last_dt[at] = dt
        ref_hist.setdefault(str(r.get("Referee", "Unknown")), []).append(
            float(r.get("HY", 2.0)) + float(r.get("AY", 2.0))
        )

    feat_df = pd.DataFrame(rows)
    PROCESSED_REAL_PATH.parent.mkdir(parents=True, exist_ok=True)
    feat_df.to_csv(PROCESSED_REAL_PATH, index=False)

    # Snapshot every tracked club's end-of-dataset state for live inference
    snapshots: Dict[str, Dict[str, float]] = {}
    for team_key in elo.keys():
        th = hist.get(team_key, [])
        thv = hist_home.get(team_key, [])
        tav = hist_away.get(team_key, [])
        st = season_tbl.get((latest_season, team_key)) or {"mp": 0.0, "pts": 0.0, "gf": 0.0, "ga": 0.0}
        ppg = st["pts"] / max(1.0, st["mp"]) if st["mp"] >= 3 else _pts_last_n(th, 10) / 5.0
        gd_pg = (st["gf"] - st["ga"]) / max(1.0, st["mp"]) if st["mp"] >= 3 else 0.0
        snapshots[team_key] = {
            "elo": round(elo.get(team_key, 1500.0), 2),
            "elo_home": round(elo_home.get(team_key, 1500.0), 2),
            "elo_away": round(elo_away.get(team_key, 1500.0), 2),
            "season_ppg": round(float(ppg), 3),
            "season_gd_pg": round(float(gd_pg), 3),
            "form5": round(_pts_last_n(th, 5), 2),
            "home_form5": round(_pts_last_n(thv, 5), 2),
            "away_form5": round(_pts_last_n(tav, 5), 2),
            "ema_sh": round(_ema(th, "sh", 8, 12.5), 2),
            "ema_sha": round(_ema(th, "sa", 8, 12.0), 2),
            "ema_sot": round(_ema(th, "sot", 8, 4.4), 2),
            "ema_sota": round(_ema(th, "sota", 8, 4.2), 2),
            "ema_gf": round(_ema(th, "gf", 8, 1.35), 2),
            "ema_ga": round(_ema(th, "ga", 8, 1.35), 2),
        }

    return feat_df, snapshots
