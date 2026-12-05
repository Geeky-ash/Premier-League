"""Data Cleaning & Feature Engineering Pipeline Module for Premier League Analytics Platform.

Transforms raw player and match fixture datasets into strictly validated,
zero-null, model-ready Pandas DataFrames persisted in data/processed/.

Player data is real (transfermarkt-datasets, see data_ingestion/fetch_real_players.py):
- player_seasons.csv        every Premier League player-season since 2019/20 (model training)
- cleaned_players.csv       the latest season (what the app shows)
- player_match_logs.json    real per-match logs for the latest season
- opposition_conceded.json  what each club conceded, by scorer position and opponent formation

The match fixtures cleaned here (raw_matches.json) are synthetic and only feed the legacy match model.
"""

import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

from data_ingestion.fetch_referee_data import (
    get_enriched_referee_df,
    save_referee_data,
)

# Configure module-level logger
logger = logging.getLogger(__name__)
if not logger.handlers:
    handler = logging.StreamHandler()
    formatter = logging.Formatter(
        "[%(asctime)s] [%(levelname)s] [%(name)s]: %(message)s"
    )
    handler.setFormatter(formatter)
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)

PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
RAW_DATA_DIR: Path = PROJECT_ROOT / "data" / "raw"
PROCESSED_DATA_DIR: Path = PROJECT_ROOT / "data" / "processed"
PLAYER_SEASONS_PATH: Path = PROCESSED_DATA_DIR / "player_seasons.csv"
CLEANED_PLAYERS_PATH: Path = PROCESSED_DATA_DIR / "cleaned_players.csv"
PLAYER_MATCH_LOGS_PATH: Path = PROCESSED_DATA_DIR / "player_match_logs.json"
OPPOSITION_PATH: Path = PROCESSED_DATA_DIR / "opposition_conceded.json"


def validate_zero_nulls(df: pd.DataFrame, dataset_name: str = "DataFrame") -> None:
    """Enforces zero null/NaN values across all columns."""
    null_counts = df.isnull().sum()
    total_nulls = int(null_counts.sum())
    if total_nulls > 0:
        offending_cols = null_counts[null_counts > 0].to_dict()
        msg = f"Data validation failed for '{dataset_name}': {total_nulls} nulls found in {offending_cols}"
        logger.error(msg)
        raise ValueError(msg)
    logger.info("Validation passed: '%s' has 0 null values.", dataset_name)


def validate_player_bounds(df: pd.DataFrame) -> None:
    """Validates realistic physical and statistical bounds for player records."""
    if (df["age"] < 15).any() or (df["age"] > 45).any():
        raise ValueError("Player age bounds violated: must be between 15 and 45.")

    if (df["minutes_played"] < 0).any() or (df["minutes_played"] > 4500).any():
        raise ValueError("Player minutes_played bounds violated: must be in [0, 4500].")

    if (df["goals"] < 0).any() or (df["assists"] < 0).any():
        raise ValueError("Goals and assists must be non-negative.")

    if (df["market_value_eur_m"] <= 0).any():
        raise ValueError("market_value_eur_m must be strictly positive.")

    valid_positions = {"FW", "MF", "DF", "GK"}
    invalid_pos = set(df["position"].unique()) - valid_positions
    if invalid_pos:
        raise ValueError(f"Encountered unexpected player positions: {invalid_pos}")


def validate_match_bounds(df: pd.DataFrame) -> None:
    """Validates bounds and logical consistency for match fixtures."""
    valid_results = {"H", "D", "A"}
    invalid_results = set(df["full_time_result"].unique()) - valid_results
    if invalid_results:
        raise ValueError(f"Invalid full_time_result values: {invalid_results}")

    if (df["home_goals"] < 0).any() or (df["away_goals"] < 0).any():
        raise ValueError("Match goal counts cannot be negative.")

    if (df["home_shots"] < 0).any() or (df["away_shots"] < 0).any():
        raise ValueError("Match shot counts cannot be negative.")

    if (df["home_possession"] < 0.0).any() or (df["home_possession"] > 100.0).any():
        raise ValueError("Possession must be between 0.0 and 100.0.")


PLAYER_REQUIRED_COLUMNS: List[str] = [
    "name", "club", "age", "position", "minutes_played", "goals", "assists", "market_value_eur_m",
]
PLAYER_COUNT_COLUMNS: List[str] = [
    "age", "minutes_played", "appearances", "starts", "goals", "assists",
    "yellow_cards", "red_cards", "market_value_eur_m",
]


def clean_player_stats(df: pd.DataFrame) -> pd.DataFrame:
    """Cleans player statistics with median/mode imputation and per-90 rates.

    Only recorded statistics are kept; no column is derived from another by a made-up ratio.
    """
    logger.info("Cleaning player statistics DataFrame (Initial shape: %s)", df.shape)
    clean_df = df.copy()

    missing_cols = [c for c in PLAYER_REQUIRED_COLUMNS if c not in clean_df.columns]
    if missing_cols:
        raise ValueError(f"Player DataFrame missing essential columns: {missing_cols}")

    if "player_id" in clean_df.columns:
        clean_df = clean_df.drop_duplicates(subset=["player_id"]).copy()
    else:
        clean_df = clean_df.drop_duplicates(subset=["name", "club"]).copy()

    for col in PLAYER_COUNT_COLUMNS:
        if col in clean_df.columns:
            clean_df[col] = pd.to_numeric(clean_df[col], errors="coerce")
            median_val = clean_df[col].median()
            if pd.isna(median_val):
                median_val = 0.0
            clean_df[col] = clean_df[col].fillna(median_val)

    for col in ["position", "club", "name"]:
        clean_df[col] = clean_df[col].astype(str).str.strip()
        clean_df[col] = clean_df[col].replace(["nan", "None", ""], np.nan)
        mode_series = clean_df[col].mode()
        mode_val = mode_series.iloc[0] if not mode_series.empty else "Unknown"
        clean_df[col] = clean_df[col].fillna(mode_val)

    pos_mapping = {
        "FORWARD": "FW", "ATTACKER": "FW", "ATTACK": "FW", "STRIKER": "FW", "WINGER": "FW",
        "MIDFIELDER": "MF", "MIDFIELD": "MF",
        "DEFENDER": "DF", "DEFENCE": "DF",
        "GOALKEEPER": "GK", "KEEPER": "GK",
    }
    clean_df["position"] = clean_df["position"].str.upper().apply(lambda p: pos_mapping.get(p, p))

    adj_minutes = np.maximum(clean_df["minutes_played"].values, 90.0)
    clean_df["goals_per_90"] = np.round(clean_df["goals"] * 90.0 / adj_minutes, 2)
    clean_df["assists_per_90"] = np.round(clean_df["assists"] * 90.0 / adj_minutes, 2)

    validate_zero_nulls(clean_df, "Player Stats")
    validate_player_bounds(clean_df)

    logger.info("Successfully cleaned player statistics (Final shape: %s)", clean_df.shape)
    return clean_df


def clean_match_fixtures(df: pd.DataFrame) -> pd.DataFrame:
    """Cleans and engineers match fixture datasets for match outcome modeling."""
    logger.info("Cleaning match fixtures DataFrame (Initial shape: %s)", df.shape)
    clean_df = df.copy()

    required_cols = [
        "home_team", "away_team", "home_goals", "away_goals",
        "full_time_result", "home_shots", "away_shots", "home_possession"
    ]
    missing_cols = [c for c in required_cols if c not in clean_df.columns]
    if missing_cols:
        raise ValueError(f"Match DataFrame missing required columns: {missing_cols}")

    if "match_id" in clean_df.columns:
        clean_df = clean_df.drop_duplicates(subset=["match_id"]).copy()
    else:
        clean_df = clean_df.drop_duplicates(subset=["home_team", "away_team", "date"]).copy()

    numeric_cols = [
        "home_goals", "away_goals", "home_shots", "away_shots",
        "home_shots_on_target", "away_shots_on_target",
        "home_possession", "away_possession",
        "home_form_points_last_5", "away_form_points_last_5"
    ]
    for col in numeric_cols:
        if col in clean_df.columns:
            clean_df[col] = pd.to_numeric(clean_df[col], errors="coerce")
            median_val = clean_df[col].median()
            if pd.isna(median_val):
                median_val = 0.0
            clean_df[col] = clean_df[col].fillna(median_val)

    clean_df["full_time_result"] = clean_df["full_time_result"].astype(str).str.upper().str.strip()

    def determine_result(row: pd.Series) -> str:
        if row["home_goals"] > row["away_goals"]:
            return "H"
        elif row["home_goals"] < row["away_goals"]:
            return "A"
        return "D"

    clean_df["full_time_result"] = clean_df.apply(determine_result, axis=1)

    clean_df["goal_difference"] = clean_df["home_goals"] - clean_df["away_goals"]
    clean_df["shot_difference"] = clean_df["home_shots"] - clean_df["away_shots"]
    if "home_shots_on_target" in clean_df.columns and "away_shots_on_target" in clean_df.columns:
        clean_df["sot_difference"] = clean_df["home_shots_on_target"] - clean_df["away_shots_on_target"]
    else:
        clean_df["sot_difference"] = clean_df["shot_difference"] * 0.4

    clean_df["possession_difference"] = clean_df["home_possession"] - clean_df["away_possession"]
    clean_df["home_advantage"] = 1

    if "home_form_points_last_5" not in clean_df.columns:
        clean_df["home_form_points_last_5"] = 7.0
    if "away_form_points_last_5" not in clean_df.columns:
        clean_df["away_form_points_last_5"] = 7.0
    clean_df["form_difference"] = (
        clean_df["home_form_points_last_5"] - clean_df["away_form_points_last_5"]
    )

    # ── Referee Impact Feature Injection ──
    ref_df = get_enriched_referee_df()
    n_refs = len(ref_df)

    if "referee_name" not in clean_df.columns:
        clean_df["referee_name"] = [
            ref_df.iloc[i % n_refs]["referee_name"] for i in range(len(clean_df))
        ]

    ref_yellows_map = dict(zip(ref_df["referee_name"], ref_df["yellow_cards_per_game"]))
    ref_strict_map = dict(zip(ref_df["referee_name"], ref_df["referee_strictness_index"]))

    if "referee_yellows_per_game" not in clean_df.columns:
        clean_df["referee_yellows_per_game"] = (
            clean_df["referee_name"].map(ref_yellows_map).fillna(4.20)
        )
    if "referee_strictness_index" not in clean_df.columns:
        clean_df["referee_strictness_index"] = (
            clean_df["referee_name"].map(ref_strict_map).fillna(5.00)
        )

    validate_zero_nulls(clean_df, "Match Fixtures")
    validate_match_bounds(clean_df)

    logger.info("Successfully cleaned match fixtures with referee metrics (Final shape: %s)", clean_df.shape)
    return clean_df


def build_real_player_datasets(force_refresh: bool = False) -> Path:
    """Builds every real player artifact in data/processed/ from the cached source tables.

    Returns:
        Path: Path to cleaned_players.csv (latest season).
    """
    from data_ingestion.fetch_real_matches import fetch_or_load_real_pl_matches
    from data_ingestion.fetch_real_players import fetch_or_load_real_player_tables
    from data_ingestion.real_player_features import (
        build_opposition_profiles,
        build_player_match_logs,
        build_player_seasons,
    )

    PROCESSED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    tables = fetch_or_load_real_player_tables(force_refresh=force_refresh)

    seasons_df = build_player_seasons(tables)
    seasons_df.to_csv(PLAYER_SEASONS_PATH, index=False)

    latest = int(seasons_df["season"].max())
    current = clean_player_stats(seasons_df[seasons_df["season"] == latest].reset_index(drop=True))
    current = current.sort_values(["minutes_played", "player_id"], ascending=[False, True])
    current.to_csv(CLEANED_PLAYERS_PATH, index=False)
    logger.info("Persisted %d real %s players to %s", len(current), current["season_label"].iloc[0], CLEANED_PLAYERS_PATH)

    logs = build_player_match_logs(tables, latest, current["player_id"].astype(int).tolist())
    with open(PLAYER_MATCH_LOGS_PATH, "w", encoding="utf-8") as f:
        json.dump(logs, f, ensure_ascii=False)

    try:
        real_matches = fetch_or_load_real_pl_matches()
    except Exception as exc:  # shots/corners are optional extras
        logger.warning("Real match stats unavailable for opposition profiles: %s", exc)
        real_matches = None
    opposition = build_opposition_profiles(tables, latest, real_matches)
    with open(OPPOSITION_PATH, "w", encoding="utf-8") as f:
        json.dump(opposition, f, indent=2, ensure_ascii=False)

    return CLEANED_PLAYERS_PATH


def run_pipeline() -> Tuple[Path, Path]:
    """Builds the real player artifacts and cleans the (synthetic) legacy match fixtures."""
    PROCESSED_DATA_DIR.mkdir(parents=True, exist_ok=True)
    raw_matches_file = RAW_DATA_DIR / "raw_matches.json"
    if not raw_matches_file.exists():
        from data_ingestion.fetch_api_data import generate_synthetic_match_fallback
        generate_synthetic_match_fallback()

    save_referee_data()

    cleaned_players_path = build_real_player_datasets()

    with open(raw_matches_file, "r", encoding="utf-8") as f:
        raw_matches_dict = json.load(f)
    cleaned_matches_df = clean_match_fixtures(pd.DataFrame(raw_matches_dict.get("matches", [])))
    cleaned_matches_path = PROCESSED_DATA_DIR / "cleaned_matches.csv"
    try:
        cleaned_matches_df.to_csv(cleaned_matches_path, index=False)
        logger.info("Persisted cleaned match fixtures to %s", cleaned_matches_path)
    except (PermissionError, OSError) as exc:
        logger.warning("Filesystem write restricted for %s: %s", cleaned_matches_path, exc)

    return cleaned_players_path, cleaned_matches_path


if __name__ == "__main__":
    p_path, m_path = run_pipeline()
    print(f"Cleaning pipeline executed successfully:\n - {p_path}\n - {m_path}")
