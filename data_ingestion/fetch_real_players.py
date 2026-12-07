"""Real Premier League player data ingestion (transfermarkt-datasets, CC0).

Source: https://github.com/dcaribou/transfermarkt-datasets (licence: CC0-1.0), which publishes
cleaned Transfermarkt data as CSV files. We download the published files (we do not scrape any
site), keep only Premier League ("GB1") rows from 2019/20 onward, and cache compact CSVs in
data/raw/:

- real_pl_games.csv          one row per league match (clubs, score, formations)
- real_pl_appearances.csv    one row per player per match (minutes, goals, assists, cards, started)
- real_pl_players.csv        player profiles (birth date, position, sub-position, photo URL)
- real_pl_valuations.csv     market value history for those players

Never crashes for lack of network: if the download fails, the cached CSVs are used; if there is no
cache either, a RuntimeError explains what is missing.

What the source does NOT contain: shots, passes, dribbles, tackles, interceptions, aerial duels,
fouls or xG. Features built on those were removed rather than kept synthetic.

Upstream status (checked 2026-12-06): updates are paused; the data is complete through the
2025/26 season (appearances to 2026-06-28, valuations to 2026-06-12).
"""

import io
import logging
import urllib.request
from pathlib import Path
from typing import Dict, Optional

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = PROJECT_ROOT / "data" / "raw"

TM_BASE_URL = "https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data"
SOURCE_NAME = "transfermarkt-datasets (github.com/dcaribou/transfermarkt-datasets, CC0-1.0)"
COMPETITION_ID = "GB1"  # Premier League
FIRST_SEASON = 2019  # Season start year; 2019 = 2019/20, matching the match-predictor data.

RAW_PATHS: Dict[str, Path] = {
    "games": RAW_DIR / "real_pl_games.csv",
    "appearances": RAW_DIR / "real_pl_appearances.csv",
    "players": RAW_DIR / "real_pl_players.csv",
    "valuations": RAW_DIR / "real_pl_valuations.csv",
}

# Transfermarkt club names -> the display names used across this app.
CLUB_DISPLAY_NAMES: Dict[str, str] = {
    "AFC Bournemouth": "Bournemouth",
    "Arsenal FC": "Arsenal",
    "Brentford FC": "Brentford",
    "Brighton & Hove Albion": "Brighton",
    "Burnley FC": "Burnley",
    "Chelsea FC": "Chelsea",
    "Everton FC": "Everton",
    "Fulham FC": "Fulham",
    "Liverpool FC": "Liverpool",
    "Sunderland AFC": "Sunderland",
    "Southampton FC": "Southampton",
    "Ipswich Town": "Ipswich Town",
    "Luton Town": "Luton Town",
    "Sheffield United": "Sheffield United",
    "Watford FC": "Watford",
    "Norwich City": "Norwich City",
    "West Bromwich Albion": "West Bromwich Albion",
}

POSITION_CODES: Dict[str, str] = {
    "Attack": "FW",
    "Midfield": "MF",
    "Defender": "DF",
    "Goalkeeper": "GK",
}


def club_display_name(name: str) -> str:
    """Maps a Transfermarkt club name to the short display name used by the app."""
    name = str(name or "").strip()
    if name in CLUB_DISPLAY_NAMES:
        return CLUB_DISPLAY_NAMES[name]
    for suffix in (" FC", " AFC"):
        if name.endswith(suffix):
            return name[: -len(suffix)].strip()
    return name


def season_label(start_year: int) -> str:
    """2025 -> '2025/26'."""
    return f"{start_year}/{str(start_year + 1)[-2:]}"


def _download_csv(table: str, timeout: int = 120) -> pd.DataFrame:
    url = f"{TM_BASE_URL}/{table}.csv.gz"
    req = urllib.request.Request(url, headers={"User-Agent": "PlayerStatsAnalytics/2.6"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        payload = resp.read()
    return pd.read_csv(io.BytesIO(payload), compression="gzip", low_memory=False)


def _started_flags(appearances: pd.DataFrame, events: pd.DataFrame) -> pd.Series:
    """A player started unless a substitution event brought him on in that match."""
    subs = events[events["type"] == "Substitutions"].dropna(subset=["player_in_id"])
    came_on = set(zip(subs["game_id"].astype(int), subs["player_in_id"].astype(int)))
    keys = zip(appearances["game_id"].astype(int), appearances["player_id"].astype(int))
    return pd.Series([k not in came_on for k in keys], index=appearances.index)


def download_real_player_tables() -> Dict[str, pd.DataFrame]:
    """Downloads the published tables and reduces them to Premier League 2019/20+ rows."""
    games = _download_csv("games")
    games = games[(games["competition_id"] == COMPETITION_ID) & (games["season"] >= FIRST_SEASON)].copy()
    games = games[
        [
            "game_id", "season", "round", "date", "home_club_id", "away_club_id",
            "home_club_name", "away_club_name", "home_club_goals", "away_club_goals",
            "home_club_formation", "away_club_formation", "referee",
        ]
    ]
    game_ids = set(games["game_id"].astype(int))

    apps = _download_csv("appearances")
    apps = apps[apps["game_id"].isin(game_ids)].copy()

    events = _download_csv("game_events")
    events = events[events["game_id"].isin(game_ids)]
    apps["started"] = _started_flags(apps, events)

    apps = apps.merge(
        games[["game_id", "season", "home_club_id", "away_club_id", "home_club_name", "away_club_name"]],
        on="game_id",
        how="inner",
    )
    is_home = apps["player_club_id"] == apps["home_club_id"]
    apps["venue"] = np.where(is_home, "H", "A")
    apps["club"] = np.where(is_home, apps["home_club_name"], apps["away_club_name"])
    apps["opponent"] = np.where(is_home, apps["away_club_name"], apps["home_club_name"])
    apps = apps[
        [
            "game_id", "date", "season", "player_id", "club", "opponent", "venue", "started",
            "minutes_played", "goals", "assists", "yellow_cards", "red_cards",
        ]
    ].sort_values(["date", "game_id", "player_id"])

    player_ids = set(apps["player_id"].astype(int))
    players = _download_csv("players")
    players = players[players["player_id"].isin(player_ids)][
        ["player_id", "name", "date_of_birth", "position", "sub_position", "foot", "height_in_cm", "image_url"]
    ]

    vals = _download_csv("player_valuations")
    vals = vals[vals["player_id"].isin(player_ids)][["player_id", "date", "market_value_in_eur"]]

    return {"games": games, "appearances": apps, "players": players, "valuations": vals}


def _load_cached() -> Optional[Dict[str, pd.DataFrame]]:
    if not all(p.exists() for p in RAW_PATHS.values()):
        return None
    return {name: pd.read_csv(path) for name, path in RAW_PATHS.items()}


def fetch_or_load_real_player_tables(force_refresh: bool = False) -> Dict[str, pd.DataFrame]:
    """Returns the cached Premier League player tables, downloading them first if needed.

    Network failures never raise while a cache exists: the cached snapshot is returned instead.
    """
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    cached = None if force_refresh else _load_cached()
    if cached is not None:
        return cached

    try:
        tables = download_real_player_tables()
        for name, df in tables.items():
            df.to_csv(RAW_PATHS[name], index=False)
        logger.info(
            "Cached real PL player tables: %s",
            {name: len(df) for name, df in tables.items()},
        )
        return {name: pd.read_csv(path) for name, path in RAW_PATHS.items()}
    except Exception as exc:  # network, HTTP or parse failure
        logger.warning("Could not download real player data from %s: %s", TM_BASE_URL, exc)

    cached = _load_cached()
    if cached is not None:
        return cached
    raise RuntimeError(
        "Real player data unavailable: download failed and no cached data/raw/real_pl_*.csv files found."
    )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    out = fetch_or_load_real_player_tables(force_refresh=True)
    for table_name, frame in out.items():
        print(f"{table_name}: {len(frame)} rows -> {RAW_PATHS[table_name]}")
