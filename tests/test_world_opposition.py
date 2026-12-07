"""Offline tests for the multi-league opposition builder (data_ingestion/fetch_world_opposition.py)."""

import pandas as pd

from backend.services.live_scoreboard import _resolve_espn_team
from data_ingestion import fetch_world_opposition as w


def test_names_match_espn_one_to_one():
    tm = ["FC Barcelona", "Real Betis Balompié", "RCD Espanyol Barcelona", "Inter Milan", "Sport Club do Recife"]
    espn = ["Barcelona", "Real Betis", "Espanyol", "Internazionale", "Sport", "Real Madrid"]
    got = w.match_names(tm, espn)
    assert got == {
        "FC Barcelona": "Barcelona",
        "Real Betis Balompié": "Real Betis",
        "RCD Espanyol Barcelona": "Espanyol",
        "Inter Milan": "Internazionale",  # NAME_OVERRIDES
        "Sport Club do Recife": "Sport",  # NAME_OVERRIDES
    }
    # A name with no counterpart stays unmatched instead of grabbing the closest wrong club.
    assert w.match_names(["Hamburger SV"], ["Bayern Munich", "Borussia Dortmund"]) == {}


def test_short_names_and_slugs():
    assert w.short_club_name("Al-Nassr Football Club") == "Al-Nassr"
    assert w.short_club_name("FC Lugano") == "Lugano"
    assert w.short_club_name("Sevilla") == "Sevilla"
    assert w.slugify("Atlético Madrid") == "atletico-madrid"
    assert w.espn_team_slug("Bodo/Glimt", "123") == "espn-123-bodo-glimt"


def test_season_choice_skips_a_season_that_has_only_started():
    games = pd.DataFrame({"season": [2023] * 380 + [2024] * 380 + [2025] * 120})
    assert w.choose_season(games) == 2024
    games = pd.DataFrame({"season": [2024] * 306 + [2025] * 300})
    assert w.choose_season(games) == 2025


def test_season_labels_follow_the_match_dates():
    assert w.season_label_from_dates(pd.Series(["2025-08-15", "2026-05-24"])) == "2025/26"
    assert w.season_label_from_dates(pd.Series(["2025-03-01", "2025-11-30"])) == "2025"


def test_goal_contributions_skip_own_goals():
    events = pd.DataFrame([
        {"game_id": 1, "type": "Goals", "player_id": 10, "player_assist_id": 11, "club_id": 100, "description": ", Header"},
        {"game_id": 1, "type": "Goals", "player_id": 10, "player_assist_id": None, "club_id": 100, "description": ", Penalty"},
        {"game_id": 1, "type": "Goals", "player_id": 20, "player_assist_id": None, "club_id": 200, "description": ", Own-goal"},
        {"game_id": 1, "type": "Cards", "player_id": 30, "player_assist_id": None, "club_id": 200, "description": "Yellow"},
    ])
    got = w.goal_contributions(events).set_index("player_id")
    assert got.loc[10, "goals"] == 2 and got.loc[10, "assists"] == 0
    assert got.loc[11, "goals"] == 0 and got.loc[11, "assists"] == 1
    assert 20 not in got.index and 30 not in got.index


def _fake_league():
    """Four clubs, a double round robin (12 games), one goal per game by the home side's striker."""
    clubs = {1: "Alpha FC", 2: "Beta Football Club", 3: "Gamma CF", 4: "Delta SC"}
    rows, events = [], []
    gid = 0
    for h in clubs:
        for a in clubs:
            if h == a:
                continue
            gid += 1
            rows.append({
                "game_id": gid, "competition_id": "ES1", "season": 2025, "date": f"2025-{8 + gid // 4:02d}-{1 + gid:02d}",
                "home_club_id": h, "away_club_id": a, "home_club_name": clubs[h], "away_club_name": clubs[a],
                "home_club_goals": 1, "away_club_goals": 0, "home_club_formation": "4-3-3", "away_club_formation": "4-4-2",
            })
            events.append({"game_id": gid, "type": "Goals", "player_id": 1000 + h, "player_assist_id": 2000 + h, "club_id": h, "description": ""})
    players = pd.DataFrame(
        [{"player_id": 1000 + c, "name": f"Striker {c}", "sub_position": "Centre-Forward", "image_url": f"https://img/{c}.jpg"} for c in clubs]
        + [{"player_id": 2000 + c, "name": f"Winger {c}", "sub_position": "Left Winger", "image_url": "https://img/default.jpg"} for c in clubs]
    )
    return pd.DataFrame(rows), w.goal_contributions(pd.DataFrame(events)), players


def test_build_league_end_to_end_without_network():
    games, contributions, players = _fake_league()
    espn = {"Alpha": "11", "Beta": "22", "Gamma": "33"}  # Delta has no ESPN entry
    block = w.build_league("ES1", games, contributions, players, espn_lookup=lambda league, season: espn)
    assert block["season"] == "2025" and block["matches"] == 12 and block["clubs_matched_to_espn"] == 3
    clubs = block["clubs"]
    assert set(clubs) == {"Alpha", "Beta", "Gamma", "Delta SC"}  # "SC" is kept, as in "Nashville SC"
    assert clubs["Alpha"]["espn_slug"] == "espn-11-alpha" and clubs["Delta SC"]["espn_slug"] is None
    alpha = clubs["Alpha"]
    assert alpha["matches"] == 6 and alpha["goals_conceded_total"] == 3  # lost all three away games 1-0
    assert alpha["positions"]["ST"]["goals_conceded_total"] == 3 and alpha["positions"]["LW"]["assists_conceded_total"] == 3
    assert alpha["other_goals_conceded"] == 0
    top = alpha["top_scorers_against"]
    # Scorers first, then assisters; placeholder photos are dropped.
    assert [p["name"] for p in top[:3]] == ["Striker 2", "Striker 3", "Striker 4"]
    assert {p["name"] for p in top[3:]} == {"Winger 2", "Winger 3", "Winger 4"}
    assert all(p["photo"].startswith("https://img/") for p in top[:3]) and all(p["photo"] is None for p in top[3:])
    assert alpha["formations"]["4-3-3"]["matches"] == 3


def test_build_league_needs_enough_clubs():
    games, contributions, players = _fake_league()
    tiny = games[games["home_club_id"].isin([1, 2]) & games["away_club_id"].isin([1, 2])]
    assert w.build_league("ES1", tiny, contributions, players, espn_lookup=lambda *_: {}) is None


def test_team_resolver_accepts_espn_id_slugs():
    assert _resolve_espn_team("espn-7635-sport") == {"id": "7635", "name": "Sport", "league": "all"}
