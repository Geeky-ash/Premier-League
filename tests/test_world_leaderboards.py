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
    assert slugs[:4] == ["all-europe", "all-americas", "all-asia", "all"]
    assert "la-liga" in slugs and "champions-league" in slugs and "mls" in slugs
    assert body["live_categories"] == ["goals", "assists", "goal_contributions", "goals_per90", "assists_per90", "contributions_per90"]
    groups = {l["slug"]: l["group"] for l in body["leagues"]}
    assert groups["mls"] == "americas" and groups["la-liga"] == "europe" and groups["j1-league"] == "asia"
    assert "market_value_eur_m" in body["detailed"]["categories"]


# ── League groups, per-90 and photos ──

def test_european_view_leaves_out_calendar_year_leagues(fake_espn):
    europe = wl.world_leaderboard("all-europe", "goals", 10)
    assert europe["league_name"] == "European leagues"
    assert [p["name"] for p in europe["leaders"]] == ["Kylian Mbappé", "Lamine Yamal"]
    assert "MLS" not in europe["unavailable_leagues"] and "Premier League" in europe["unavailable_leagues"]
    americas = wl.world_leaderboard("all-americas", "goals", 10)
    assert [p["name"] for p in americas["leaders"]] == ["Lionel Messi"]
    assert {s["season"] for s in wl.world_leaderboard("all", "goals", 10)["seasons"]} == {"2026-27 LALIGA", "2026 MLS"}
    assert all(l["kind"] == "league" for l in wl.leagues_for("all-europe"))


def test_per90_needs_enough_minutes():
    players = [
        {"name": "Regular", "goals": 10, "minutes": 900, "appearances": 10},
        {"name": "Super sub", "goals": 3, "minutes": 200, "appearances": 9},  # under 450 minutes
        {"name": "Unknown", "goals": 12, "minutes": None, "appearances": 12},
        {"name": "Sharp", "goals": 9, "minutes": 600, "appearances": 8},
    ]
    ranked = wl.rank(players, "goals_per90", 10)
    assert [(p["name"], p["goals_per90"]) for p in ranked] == [("Sharp", 1.35), ("Regular", 1.0)]


def test_per90_endpoint_uses_minutes(client, fake_espn, monkeypatch):
    minutes = {"1": 1200, "3": 1260, "5": 2600}
    monkeypatch.setattr(wl, "fetch_minutes", lambda league, year, season_type, aid, fetch=True: minutes.get(aid))
    body = client.get("/api/v1/leaderboards", params={"league": "la-liga", "category": "goals_per90"}).json()
    assert body["stat_category"] == "GOALS PER 90" and body["min_minutes_per90"] == 450
    top = body["leaders"][0]
    assert top["name"] == "Kylian Mbappé" and top["stat_value"] == round(15 * 90 / 1200, 2)
    assert top["minutes_played"] == 1200 and top["per_game_value"] is None
    # Minutes already known are shown on the ordinary tables too.
    goals = client.get("/api/v1/leaderboards", params={"league": "la-liga", "category": "goals"}).json()
    assert goals["leaders"][0]["minutes_played"] == 1200 and goals["leaders"][0]["per_90_value"] == 1.12


def test_per90_answers_within_its_budget_and_finishes_in_the_background(client, fake_espn, monkeypatch):
    import threading
    release = threading.Event()
    cache = {}
    calls = []

    def fake_minutes(league, year, season_type, aid, fetch=True):
        if aid in cache or not fetch:
            return cache.get(aid)
        calls.append(aid)
        if aid == "1":
            release.wait(5)  # a slow lookup
        cache[aid] = {"1": 1200, "3": 1260, "5": 2600}.get(aid)
        return cache[aid]

    monkeypatch.setattr(wl, "fetch_minutes", fake_minutes)
    monkeypatch.setattr(wl, "MINUTES_BUDGET_SECONDS", 0.3)
    first = client.get("/api/v1/leaderboards", params={"league": "la-liga", "category": "goals_per90"}).json()
    assert first["minutes_loading"] == 1
    assert "Kylian Mbappé" not in [p["name"] for p in first["leaders"]]
    # A second request while the slow lookup runs joins it instead of starting another.
    client.get("/api/v1/leaderboards", params={"league": "la-liga", "category": "goals_per90"})
    assert calls.count("1") == 1
    release.set()
    for _ in range(50):
        if "1" in cache:
            break
        threading.Event().wait(0.05)
    again = client.get("/api/v1/leaderboards", params={"league": "la-liga", "category": "goals_per90"}).json()
    assert again["minutes_loading"] == 0 and again["leaders"][0]["name"] == "Kylian Mbappé"


def test_fetch_minutes_reads_espn_and_caches(monkeypatch):
    from backend.services import live_scoreboard
    live_scoreboard._CACHE.clear()
    calls = []

    class Resp:
        def __init__(self, status, body=None):
            self.status_code, self._body = status, body or {}

        def json(self):
            return self._body

    answers = {
        "7": Resp(200, {"splits": {"categories": [{"name": "general", "stats": [{"name": "minutes", "value": 1117.0}]}]}}),
        "8": Resp(404),
        "9": Resp(503),
    }
    monkeypatch.setattr(wl, "_session", lambda: type("S", (), {"get": lambda self, url, timeout: calls.append(url) or answers[url.split("/athletes/")[1].split("/")[0]]})())
    assert wl.fetch_minutes(LA_LIGA, 2026, 14357, "7") == 1117
    assert wl.fetch_minutes(LA_LIGA, 2026, 14357, "7") == 1117 and len(calls) == 1  # cached
    assert "/esp.1/seasons/2026/types/14357/athletes/7/statistics" in calls[0]
    assert wl.fetch_minutes(LA_LIGA, 2026, 14357, "8") is None
    assert wl.fetch_minutes(LA_LIGA, 2026, 14357, "8") is None and len(calls) == 2  # "no data" is cached
    assert wl.fetch_minutes(LA_LIGA, 2026, 14357, "9") is None
    assert wl.fetch_minutes(LA_LIGA, 2026, 14357, "9") is None and len(calls) == 4  # server errors are retried
    assert wl.fetch_minutes(LA_LIGA, None, None, "10") is None and len(calls) == 4
    live_scoreboard._CACHE.clear()


def test_curated_photos_fill_missing_headshots():
    data = payload([athlete("1", "Kylian Mbappe", "Real Madrid", 14, 15, 3), athlete("2", "Raphinha", "Barcelona", 13, 9, 5)], [])
    players = {p["name"]: p for p in wl.parse_leaders(data, LA_LIGA)}
    assert players["Kylian Mbappe"]["photo"].startswith("https://")  # accents don't matter
    assert players["Raphinha"]["photo"] == ""
