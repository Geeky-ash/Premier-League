"""Data Ingestion Module for Premier League Analytics Platform.

Fetches historical and live match fixtures, standings, and player statistics
from football-data.org (or compatible REST APIs) with robust rate-limit handling,
exponential backoff, and automatic local JSON persistence/fallback in data/raw/.
"""

import json
import logging
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests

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

# Base Paths and API Configuration
PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
RAW_DATA_DIR: Path = PROJECT_ROOT / "data" / "raw"
DEFAULT_BASE_URL: str = "https://api.football-data.org/v4"
DEFAULT_TIMEOUT: Tuple[float, float] = (3.05, 10.0)


def save_raw_json(data: Dict[str, Any], filename: str) -> Path:
    """Persists a dictionary/JSON payload to the data/raw/ directory.

    Args:
        data: The JSON-serializable dictionary to store.
        filename: Target filename (e.g. 'matches_2023_2024.json').

    Returns:
        Path: Absolute path to the target file.
    """
    RAW_DATA_DIR.mkdir(parents=True, exist_ok=True)
    target_path = RAW_DATA_DIR / filename
    try:
        with open(target_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        logger.info("Successfully persisted raw payload to %s", target_path)
    except (PermissionError, OSError) as exc:
        logger.warning("Filesystem write restricted for %s: %s", target_path, exc)
    return target_path


def load_cached_json(filename: str) -> Optional[Dict[str, Any]]:
    """Loads a previously cached JSON dataset from data/raw/ if available.

    Args:
        filename: Name of the cached file to read.

    Returns:
        Optional[Dict[str, Any]]: Parsed JSON dictionary if found, else None.
    """
    target_path = RAW_DATA_DIR / filename
    if not target_path.exists():
        logger.warning("Cache file not found at %s", target_path)
        return None

    try:
        with open(target_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        logger.info("Successfully loaded cached payload from %s", target_path)
        return data
    except Exception as exc:
        logger.error("Error reading cached file %s: %s", target_path, exc)
        return None


def fetch_football_data(
    endpoint: str,
    api_key: str = "",
    base_url: str = DEFAULT_BASE_URL,
    max_retries: int = 3,
    backoff_factor: float = 2.0,
    timeout: Tuple[float, float] = DEFAULT_TIMEOUT,
    fallback_cache_file: Optional[str] = None,
) -> Dict[str, Any]:
    """Fetches football data from external REST endpoint with resilience.

    Implements automatic exponential backoff for HTTP 429 (Rate Limits) and
    5xx server errors, graceful exception handling, and offline cache fallback.

    Args:
        endpoint: API route string (e.g., '/competitions/PL/matches').
        api_key: Optional API authentication token (X-Auth-Token).
        base_url: Base URL of the football API service.
        max_retries: Maximum number of retry attempts before fallback.
        backoff_factor: Multiplier for exponential sleep duration on rate limit.
        timeout: Tuple containing (connect_timeout, read_timeout) in seconds.
        fallback_cache_file: Optional file name to load from data/raw/ if network fails.

    Returns:
        Dict[str, Any]: JSON response dictionary either from live API or cache.

    Raises:
        RuntimeError: If all retries fail and no cached fallback exists.
    """
    clean_endpoint = endpoint.lstrip("/")
    url = f"{base_url.rstrip('/')}/{clean_endpoint}"
    headers: Dict[str, str] = {}
    if api_key:
        headers["X-Auth-Token"] = api_key

    cache_filename = (
        fallback_cache_file
        or f"cache_{clean_endpoint.replace('/', '_').replace('?', '_')}.json"
    )

    for attempt in range(1, max_retries + 1):
        try:
            logger.info("Requesting [%s] (Attempt %d/%d)", url, attempt, max_retries)
            response = requests.get(url, headers=headers, timeout=timeout)

            # Handle rate limiting specifically
            if response.status_code == 429:
                sleep_seconds = backoff_factor**attempt
                logger.warning(
                    "HTTP 429 Rate Limit exceeded. Backing off for %.1f seconds...",
                    sleep_seconds,
                )
                time.sleep(sleep_seconds)
                continue

            response.raise_for_status()
            data: Dict[str, Any] = response.json()

            # Cache the successful response for offline resilience
            save_raw_json(data, cache_filename)
            return data

        except requests.exceptions.HTTPError as http_err:
            status = getattr(response, "status_code", "UNKNOWN")
            logger.error("HTTP error occurred: %s (Status: %s)", http_err, status)
            if attempt == max_retries:
                break
            time.sleep(backoff_factor)

        except (requests.exceptions.ConnectionError, requests.exceptions.Timeout) as net_err:
            logger.warning(
                "Network connection/timeout error on attempt %d: %s", attempt, net_err
            )
            if attempt == max_retries:
                break
            time.sleep(backoff_factor)

        except requests.exceptions.RequestException as req_err:
            logger.error("Unexpected requests exception: %s", req_err)
            break

    # Fallback Mechanism: attempt to load existing raw snapshot
    logger.warning("Network request failed. Attempting offline fallback from data/raw/...")
    cached_data = load_cached_json(cache_filename)
    if cached_data is not None:
        logger.info("Fallback succeeded: Loaded cached data from %s", cache_filename)
        return cached_data

    default_match_cache = load_cached_json("raw_matches.json")
    if ("match" in endpoint.lower() or "fixture" in endpoint.lower()) and default_match_cache:
        logger.info("Fallback succeeded using 'raw_matches.json'")
        return default_match_cache

    raise RuntimeError(
        f"Failed to fetch data from {url} after {max_retries} attempts and no local "
        f"fallback cache ({cache_filename}) was found in {RAW_DATA_DIR}."
    )


def generate_synthetic_match_fallback() -> Path:
    """Writes the synthetic match dataset used by the legacy (non-real) match model.

    Player data is no longer generated here: real player statistics come from
    data_ingestion/fetch_real_players.py. These generated matches only feed
    models/train_match_model.py::train_match_model; the real match predictor uses
    football-data.co.uk results (data_ingestion/fetch_real_matches.py).

    Returns:
        Path: Path to raw_matches.json.
    """
    import random

    RAW_DATA_DIR.mkdir(parents=True, exist_ok=True)
    matches_path = RAW_DATA_DIR / "raw_matches.json"
    clubs = [
        "Manchester City", "Arsenal", "Liverpool", "Aston Villa", "Tottenham Hotspur",
        "Chelsea", "Newcastle United", "Manchester United", "West Ham United", "Crystal Palace",
        "Brighton & Hove Albion", "Bournemouth", "Fulham", "Wolverhampton Wanderers", "Everton",
        "Brentford", "Nottingham Forest", "Leicester City", "Southampton", "Ipswich Town"
    ]

    # Synthetic match dataset (full 380-match schedule)
    match_list: List[Dict[str, Any]] = []
    match_id = 1001

    # Team ratings for generating realistic outcomes
    team_strengths: Dict[str, float] = {
        "Manchester City": 92.0, "Arsenal": 89.0, "Liverpool": 88.0, "Aston Villa": 81.0,
        "Tottenham Hotspur": 80.0, "Chelsea": 80.0, "Newcastle United": 79.0,
        "Manchester United": 78.0, "West Ham United": 75.0, "Crystal Palace": 74.0,
        "Brighton & Hove Albion": 75.0, "Bournemouth": 73.0, "Fulham": 73.0,
        "Wolverhampton Wanderers": 72.0, "Everton": 72.0, "Brentford": 72.0,
        "Nottingham Forest": 70.0, "Leicester City": 69.0, "Southampton": 67.0,
        "Ipswich Town": 66.0
    }

    match_dates = [f"2023-08-{(d % 28) + 1:02d}" for d in range(380)]
    match_rng = random.Random(42)

    for i in range(len(clubs)):
        for j in range(len(clubs)):
            if i == j:
                continue
            home = clubs[i]
            away = clubs[j]
            base_h = team_strengths.get(home, 72.0)
            base_a = team_strengths.get(away, 72.0)

            home_form = max(2, min(15, round(7.5 + (base_h - 75.0) * 0.38 + match_rng.randint(-3, 3))))
            away_form = max(1, min(15, round(7.0 + (base_a - 75.0) * 0.38 + match_rng.randint(-3, 3))))

            effective_diff = (base_h + 4.0 - base_a) + (home_form - away_form) * 0.75

            home_poss = min(76, max(26, int(round(50.0 + effective_diff * 0.85 + match_rng.randint(-5, 5)))))
            away_poss = 100 - home_poss
            home_shots = min(28, max(4, int(round(12.0 + effective_diff * 0.28 + match_rng.randint(-3, 4)))))
            away_shots = min(26, max(3, int(round(11.0 - effective_diff * 0.24 + match_rng.randint(-3, 4)))))

            tactical_edge = effective_diff + (home_shots - away_shots) * 0.45 + (home_poss - 50.0) * 0.12
            if tactical_edge > 12:
                res = match_rng.choices(["H", "D", "A"], weights=[0.74, 0.17, 0.09], k=1)[0]
            elif tactical_edge > 4:
                res = match_rng.choices(["H", "D", "A"], weights=[0.56, 0.26, 0.18], k=1)[0]
            elif tactical_edge > -4:
                res = match_rng.choices(["H", "D", "A"], weights=[0.40, 0.30, 0.30], k=1)[0]
            elif tactical_edge > -12:
                res = match_rng.choices(["H", "D", "A"], weights=[0.22, 0.26, 0.52], k=1)[0]
            else:
                res = match_rng.choices(["H", "D", "A"], weights=[0.11, 0.18, 0.71], k=1)[0]

            if res == "H":
                margin = match_rng.choices([1, 2, 3], weights=[0.58, 0.30, 0.12], k=1)[0]
                a_goals = match_rng.choices([0, 1, 2], weights=[0.55, 0.35, 0.10], k=1)[0]
                h_goals = a_goals + margin
            elif res == "A":
                margin = match_rng.choices([1, 2, 3], weights=[0.60, 0.30, 0.10], k=1)[0]
                h_goals = match_rng.choices([0, 1, 2], weights=[0.55, 0.35, 0.10], k=1)[0]
                a_goals = h_goals + margin
            else:
                h_goals = a_goals = match_rng.choices([0, 1, 2], weights=[0.28, 0.50, 0.22], k=1)[0]

            home_sot = min(home_shots, max(h_goals, int(home_shots * match_rng.uniform(0.32, 0.58))))
            away_sot = min(away_shots, max(a_goals, int(away_shots * match_rng.uniform(0.30, 0.56))))

            match_list.append({
                "match_id": match_id,
                "date": match_dates[(match_id - 1001) % len(match_dates)],
                "home_team": home,
                "away_team": away,
                "home_goals": h_goals,
                "away_goals": a_goals,
                "full_time_result": res,
                "home_shots": home_shots,
                "away_shots": away_shots,
                "home_shots_on_target": home_sot,
                "away_shots_on_target": away_sot,
                "home_possession": home_poss,
                "away_possession": away_poss,
                "home_form_points_last_5": home_form,
                "away_form_points_last_5": away_form,
            })
            match_id += 1

    try:
        with open(matches_path, "w", encoding="utf-8") as f:
            json.dump({"matches": match_list}, f, indent=2)
        logger.info("Generated %d match fixtures in %s", len(match_list), matches_path)
    except (PermissionError, OSError) as exc:
        logger.warning("Filesystem write restricted for %s: %s", matches_path, exc)

    return matches_path


# Ensure the synthetic match dataset exists when module is imported or executed directly
if not (RAW_DATA_DIR / "raw_matches.json").exists():
    generate_synthetic_match_fallback()


if __name__ == "__main__":
    api_key = os.getenv("FOOTBALL_DATA_API_KEY") or os.getenv("PL_API_KEY") or ""
    logger.info("Starting Premier League data ingestion (API key present: %s)...", bool(api_key))
    if api_key:
        try:
            logger.info("Fetching remote Premier League match fixtures...")
            fetch_football_data("competitions/PL/matches", api_key=api_key, fallback_cache_file="raw_matches.json")
        except Exception as err:
            logger.warning("Remote API fetch failed: %s. Falling back to local data.", err)
    from data_ingestion.fetch_real_players import fetch_or_load_real_player_tables

    fetch_or_load_real_player_tables()
    m_path = generate_synthetic_match_fallback()
    print(f"Ingestion completed:\n - real player tables: data/raw/real_pl_*.csv\n - synthetic legacy matches: {m_path}")
