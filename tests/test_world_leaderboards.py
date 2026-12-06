"""Live world leaderboards: ESPN leader parsing, ranking and the /leaderboards league option (offline)."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import world_leaderboards as wl


def athlete(aid, name, club, apps, goals, assists, logo="https://a.espncdn.com/t.png"):
    return {
        "athlete": {
            "id": aid,
            "displayName": name,
            "team": {"displayName": club, "logos": [{"href": logo}]},
            "statistics": [
                {"name": "appearances", "value": apps},
                {"name": "totalGoals", "value": goals},
                {"name": "goalAssists", "value": assists},
            ],
        }
    }


def payload(goal_leaders, assist_leaders, season="2026-27 Spanish LALIGA"):
    return {
        "season": {"displayName": season},
        "stats": [
            {"name": "goalsLeaders", "leaders": goal_leaders},
            {"name": "assistsLeaders", "leaders": assist_leaders},
        ],
    }


LA_LIGA = wl.LEAGUES_BY_SLUG["la-liga"]
MLS = wl.LEAGUES_BY_SLUG["mls"]


def test_parse_leaders_merges_goal_and_assist_lists():
    data = payload(
        [athlete("1", "Kylian Mbappé", "Real Madrid", 14, 15, 3), athlete("2", "Raphinha", "Barcelona", 13, 9, 5)],
        [athlete("3", "Lamine Yamal", "Barcelona", 14, 4, 11), athlete("2", "Raphinha", "Barcelona", 13, 9, 5)],
    )
    players = {p["name"]: p for p in wl.parse_leaders(data, LA_LIGA)}
    assert set(players) == {"Kylian Mbappé", "Raphinha", "Lamine Yamal"}
    raphinha = players["Raphinha"]
    assert raphinha["goal_contributions"] == 14 and raphinha["appearances"] == 13
    assert raphinha["player_slug"] == "espn-2-raphinha"
    assert raphinha["league"] == "La Liga" and raphinha["team_logo"].startswith("https://")


def test_parse_leaders_skips_entries_without_id_or_name():
    data = payload([{"athlete": {"id": "", "displayName": "Ghost"}}, {"athlete": {"id": "9"}}, {}], [])
    assert wl.parse_leaders(data, LA_LIGA) == []


def test_rank_orders_by_value_then_fewer_appearances():
    players = [
        {"name": "B", "appearances": 12, "goals": 10},
        {"name": "A", "appearances": 10, "goals": 10},
        {"name": "C", "appearances": 9, "goals": 12},
        {"name": "Zero", "appearances": 3, "goals": 0},
    ]
    assert [p["name"] for p in wl.rank(players, "goals", 10)] == ["C", "A", "B"]
    assert [p["name"] for p in wl.rank(players, "goals", 2)] == ["C", "A"]


@pytest.fixture
def fake_espn(monkeypatch):
    """Two leagues answer; every other league is unreachable."""
    by_code = {
        "esp.1": {"season": "2026-27 LALIGA", "players": wl.parse_leaders(payload(
            [athlete("1", "Kylian Mbappé", "Real Madrid", 14, 15, 3)],
            [athlete("3", "Lamine Yamal", "Barcelona", 14, 4, 11)]), LA_LIGA)},
        "usa.1": {"season": "2026 MLS", "players": wl.parse_leaders(payload(
            [athlete("5", "Lionel Messi", "Inter Miami CF", 30, 26, 14)], []), MLS)},
    }
    monkeypatch.setattr(wl, "fetch_league_leaders", lambda league: by_code.get(league["code"]))


def test_world_leaderboard_all_combines_domestic_leagues(fake_espn):
    res = wl.world_leaderboard("all", "goals", 10)
    assert [p["name"] for p in res["leaders"]] == ["Lionel Messi", "Kylian Mbappé", "Lamine Yamal"]
    assert res["league_name"] == "All leagues"
    assert "Premier League" in res["unavailable_leagues"]
    assert "Champions League" not in res["unavailable_leagues"]  # cups are not part of "all"


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_leaderboards_endpoint_with_league(client, fake_espn):
    res = client.get("/api/v1/leaderboards", params={"league": "la-liga", "category": "assists", "limit": 10})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["live"] is True and body["league"] == "la-liga" and body["league_name"] == "La Liga"
    assert body["season"] == "2026-27 LALIGA"
    top = body["leaders"][0]
    assert top["name"] == "Lamine Yamal" and top["stat_value"] == 11
    assert top["player_slug"] == "espn-3-lamine-yamal" and top["per_game_value"] == round(11 / 14, 2)
    assert top["player_id"] is None


def test_leaderboards_endpoint_rejects_bad_league_or_category(client, fake_espn):
    assert client.get("/api/v1/leaderboards", params={"league": "sunday-league"}).status_code == 400
    assert client.get("/api/v1/leaderboards", params={"league": "la-liga", "category": "red_cards"}).status_code == 400


def test_leaderboards_endpoint_503_when_every_league_is_down(client, monkeypatch):
    monkeypatch.setattr(wl, "fetch_league_leaders", lambda league: None)
    assert client.get("/api/v1/leaderboards", params={"league": "serie-a"}).status_code == 503


def test_detailed_premier_league_table_is_still_the_default(client):
    body = client.get("/api/v1/leaderboards", params={"category": "yellow_cards"}).json()
    assert body["live"] is False and body["league"] == "premier-league-detailed"
    assert body["leaders"] and body["leaders"][0]["player_id"] is not None


def test_leagues_endpoint_lists_world_competitions(client):
    body = client.get("/api/v1/leaderboards/leagues").json()
    slugs = [l["slug"] for l in body["leagues"]]
    assert slugs[0] == "all" and "la-liga" in slugs and "champions-league" in slugs and "mls" in slugs
    assert body["live_categories"] == ["goals", "assists", "goal_contributions"]
    assert "market_value_eur_m" in body["detailed"]["categories"]
