"""Unit tests for Data Ingestion and Cleaning Pipelines (TESTING.md).

Tests cover zero-null enforcement, numerical bounds validation,
missing value imputation, and defensive API fallback handling.
"""

import json
from pathlib import Path
import numpy as np
import pandas as pd
import pytest

from data_ingestion.clean_pipeline import (
    clean_player_stats,
    clean_match_fixtures,
    validate_zero_nulls,
    validate_player_bounds,
    validate_match_bounds,
    run_pipeline,
)
from data_ingestion.fetch_api_data import (
    fetch_football_data,
    generate_synthetic_match_fallback,
    RAW_DATA_DIR,
)
from data_ingestion import fetch_real_players
from data_ingestion.real_player_features import build_player_seasons


@pytest.fixture
def sample_raw_player_df() -> pd.DataFrame:
    """Fixture providing raw player records (real-source columns) with intentionally injected NaNs."""
    return pd.DataFrame([
        {
            "player_id": 101,
            "name": "Marcus Rashford",
            "club": "Manchester United",
            "age": 26,
            "position": "FW",
            "minutes_played": 2200,
            "appearances": 33,
            "yellow_cards": 4,
            "red_cards": 0,
            "goals": 7,
            "assists": 2,
            "market_value_eur_m": 60.0,
        },
        {
            "player_id": 102,
            "name": "Kobbie Mainoo",
            "club": "Manchester United",
            "age": 19,
            "position": "MF",
            "minutes_played": 1950,
            "appearances": 24,
            "yellow_cards": 6,
            "red_cards": 0,
            "goals": 3,
            "assists": 1,
            "market_value_eur_m": 50.0,
        },
        {
            # Record with intentional missing values for imputation test
            "player_id": 103,
            "name": "Trial Player",
            "club": None,
            "age": 21,
            "position": "Forward",  # Non-standard position token
            "minutes_played": None,
            "appearances": 15,
            "yellow_cards": None,
            "red_cards": 0,
            "goals": None,
            "assists": 0,
            "market_value_eur_m": 15.0,
        },
    ])


@pytest.fixture
def sample_raw_match_df() -> pd.DataFrame:
    """Fixture providing raw match records with injected NaNs."""
    return pd.DataFrame([
        {
            "match_id": 5001,
            "date": "2024-01-14",
            "home_team": "Manchester United",
            "away_team": "Tottenham Hotspur",
            "home_goals": 2,
            "away_goals": 2,
            "full_time_result": "D",
            "home_shots": 9,
            "away_shots": 16,
            "home_shots_on_target": 2,
            "away_shots_on_target": 6,
            "home_possession": 36.0,
            "away_possession": 64.0,
            "home_form_points_last_5": 7,
            "away_form_points_last_5": 10,
        },
        {
            # Record with missing possession and shots for median imputation
            "match_id": 5002,
            "date": "2024-01-15",
            "home_team": "Arsenal",
            "away_team": "Crystal Palace",
            "home_goals": 5,
            "away_goals": 0,
            "full_time_result": "H",
            "home_shots": 21,
            "away_shots": None,
            "home_shots_on_target": None,
            "away_shots_on_target": 2,
            "home_possession": None,
            "away_possession": 39.0,
            "home_form_points_last_5": None,
            "away_form_points_last_5": 4,
        },
    ])


def test_clean_player_stats_zero_nulls(sample_raw_player_df: pd.DataFrame) -> None:
    """Verifies that clean_player_stats eliminates all null values via imputation."""
    cleaned = clean_player_stats(sample_raw_player_df)
    assert cleaned.isnull().sum().sum() == 0, "Cleaned player stats contains null values!"
    assert len(cleaned) == 3


def test_clean_match_fixtures_zero_nulls(sample_raw_match_df: pd.DataFrame) -> None:
    """Verifies that clean_match_fixtures eliminates all null values."""
    cleaned = clean_match_fixtures(sample_raw_match_df)
    assert cleaned.isnull().sum().sum() == 0, "Cleaned match fixtures contains null values!"
    assert len(cleaned) == 2


def test_player_bounds_validations(sample_raw_player_df: pd.DataFrame) -> None:
    """Verifies numerical bounds rules on player records."""
    cleaned = clean_player_stats(sample_raw_player_df)

    # 1. Non-negative minutes played
    assert (cleaned["minutes_played"] >= 0).all(), "Negative minutes played found!"

    # 2. Age bounds [15, 45]
    assert (cleaned["age"] >= 15).all() and (cleaned["age"] <= 45).all(), "Invalid player age detected!"

    # 4. Market value must be strictly positive
    assert (cleaned["market_value_eur_m"] > 0).all(), "Non-positive market value found!"

    # 5. Position standardized
    assert set(cleaned["position"].unique()).issubset({"FW", "MF", "DF", "GK"})


def test_player_bounds_rejection() -> None:
    """Verifies that illegal player bounds trigger explicit ValueErrors."""
    invalid_df = pd.DataFrame([{
        "player_id": 999,
        "name": "Invalid Player",
        "club": "FC Test",
        "age": 12,  # Violates minimum age 15
        "position": "FW",
        "minutes_played": -100,  # Negative minutes
        "appearances": 5,
        "goals": 1,
        "assists": 0,
        "yellow_cards": 0,
        "red_cards": 0,
        "market_value_eur_m": -5.0,  # Negative market value
    }])

    with pytest.raises(ValueError):
        validate_player_bounds(invalid_df)


def test_match_bounds_rejection() -> None:
    """Verifies that invalid match results or scores trigger explicit ValueErrors."""
    invalid_match = pd.DataFrame([{
        "home_team": "Team A",
        "away_team": "Team B",
        "home_goals": -2,  # Negative goals
        "away_goals": 1,
        "full_time_result": "X",  # Invalid result code
        "home_shots": 5,
        "away_shots": 5,
        "home_possession": 50.0,
    }])

    with pytest.raises(ValueError):
        validate_match_bounds(invalid_match)


def test_end_to_end_pipeline_execution() -> None:
    """Running the full cleaning pipeline produces zero-null real player data and fixtures."""
    p_path, m_path = run_pipeline()
    players_df = pd.read_csv(p_path, keep_default_na=False)
    matches_df = pd.read_csv(m_path)

    assert players_df.isnull().sum().sum() == 0, "Processed players DataFrame has null values!"
    assert matches_df.isnull().sum().sum() == 0, "Processed matches DataFrame has null values!"
    assert len(players_df) >= 300, "Expected a full real Premier League season of players."
    assert players_df["season_label"].nunique() == 1
    assert len(matches_df) >= 15, "Matches dataset has fewer records than expected."


def test_real_player_tables_load_offline(monkeypatch) -> None:
    """With the network down, cached real player tables are returned instead of raising."""
    def offline(*_args, **_kwargs):
        raise OSError("network unreachable")

    monkeypatch.setattr(fetch_real_players, "download_real_player_tables", offline)
    tables = fetch_real_players.fetch_or_load_real_player_tables(force_refresh=True)
    assert set(tables) == {"games", "appearances", "players", "valuations"}
    assert len(tables["appearances"]) > 10000


def test_real_player_tables_raise_without_cache(monkeypatch, tmp_path) -> None:
    """No network and no cache is reported clearly, never answered with generated data."""
    monkeypatch.setattr(
        fetch_real_players,
        "RAW_PATHS",
        {name: tmp_path / f"{name}.csv" for name in fetch_real_players.RAW_PATHS},
    )
    monkeypatch.setattr(
        fetch_real_players, "download_real_player_tables", lambda: (_ for _ in ()).throw(OSError("offline"))
    )
    with pytest.raises(RuntimeError, match="Real player data unavailable"):
        fetch_real_players.fetch_or_load_real_player_tables(force_refresh=True)


def test_player_seasons_totals_match_appearances() -> None:
    """Season totals are exact sums of the recorded match appearances."""
    tables = fetch_real_players.fetch_or_load_real_player_tables()
    seasons = build_player_seasons(tables)
    apps = tables["appearances"]
    for _, row in seasons.sample(25, random_state=0).iterrows():
        mine = apps[(apps["player_id"] == row["player_id"]) & (apps["season"] == row["season"])]
        assert row["goals"] == mine["goals"].sum()
        assert row["assists"] == mine["assists"].sum()
        assert row["minutes_played"] == mine["minutes_played"].sum()
        assert row["appearances"] == mine["game_id"].nunique()


def test_fetch_fallback_offline() -> None:
    """Verifies that fetch_football_data safely falls back when endpoint is unreachable."""
    generate_synthetic_match_fallback()
    data = fetch_football_data(
        endpoint="/non_existent_mock_route_12345",
        api_key="",
        max_retries=1,
        fallback_cache_file="raw_matches.json",
    )
    assert isinstance(data, dict)
    assert "matches" in data
