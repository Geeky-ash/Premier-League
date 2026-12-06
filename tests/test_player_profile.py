"""Player pages: bio, season stats and match logs from ESPN (offline, fake ESPN); cache warming."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import cache_warmer, live_scoreboard, player_profile as pp, world_leaderboards as wl

AID = "231050"
NAMES = ["appearances", "starts", "totalGoals", "goalAssists", "totalShots", "shotsOnTarget", "yellowCards", "redCards"]


def test_resolve_athlete_id_from_espn_slug():
    assert pp.resolve_athlete_id("espn-231050-raphinha") == AID
    assert pp.resolve_athlete_id("ESPN-231050") == AID
    assert pp.resolve_athlete_id("") is None


def test_resolve_athlete_id_prefers_exact_name(monkeypatch):
    hits = {"players": [{"name": "Raphinha Dias", "espn_id": "1"}, {"name": "Raphinha", "espn_id": AID}]}
    monkeypatch.setattr(pp, "search_espn_players_and_teams", lambda q, limit=5: hits)
    assert pp.resolve_athlete_id("raphinha") == AID
    monkeypatch.setattr(pp, "search_espn_players_and_teams", lambda q, limit=5: {"players": []})
    assert pp.resolve_athlete_id("nobody-at-all") is None


OVERVIEW = {
    "statistics": {
        "names": NAMES,
        "splits": [
            {"displayName": "Spanish LALIGA", "stats": ["14", "13", "9", "5", "40", "18", "2", "0"]},
            {"displayName": "UEFA Champions League", "stats": ["5", "5", "4", "1", "15", "8", "1", "0"]},
        ],
    },
    "gameLog": {"statistics": [{"names": ["appearances"], "events": [
        {"eventId": "100", "stats": ["Started"]},
        {"eventId": "200", "stats": ["Sub"]},
    ]}]},
}


def test_parse_season_rows_and_totals():
    season = pp.parse_season(OVERVIEW)
    assert [c["name"] for c in season["competitions"]] == ["Spanish LALIGA", "UEFA Champions League"]
    assert season["competitions"][0]["goals"] == 9 and season["competitions"][1]["shots_on_target"] == 8
    assert season["totals"]["goals"] == 13 and season["totals"]["appearances"] == 19 and season["totals"]["assists"] == 6
    assert pp.parse_season({}) == {"competitions": [], "totals": {}}


def game_log(events, league, extra_leagues=()):
    return {
        "names": ["totalGoals", "goalAssists", "totalShots"],
        "filters": [
            {"name": "season", "value": "2026"},
            {"name": "league", "value": league, "options": [{"value": league}, *({"value": x} for x in extra_leagues)]},
        ],
        "events": {e["id"]: e for e in events},
        "seasonTypes": [{"categories": [{"events": [{"eventId": e["id"], "stats": e.pop("_stats")} for e in events]}]}],
    }


def ev(eid, date, at_vs, opp, home_score, away_score, comp, stats):
    return {"id": eid, "gameDate": date, "atVs": at_vs, "opponent": {"displayName": opp, "logo": ""},
            "homeTeamScore": home_score, "awayTeamScore": away_score, "leagueShortName": comp, "_stats": stats}


def test_parse_game_log_scores_from_the_players_side():
    payload = game_log([
        ev("100", "2026-11-30T20:00Z", "@", "Real Betis", "1", "3", "LALIGA", ["2", "0", "4"]),
        ev("101", "2026-11-23T20:00Z", "vs", "Getafe", "1", "1", "LALIGA", ["0", "1", "1"]),
    ], "esp.1")
    rows = {r["id"]: r for r in pp.parse_game_log(payload, {"100": True})}
    away = rows["100"]
    assert (away["venue"], away["goals_for"], away["goals_against"], away["result"]) == ("A", 3, 1, "W")
    assert (away["goals"], away["assists"], away["shots"], away["started"]) == (2, 0, 4, True)
    home = rows["101"]
    assert (home["venue"], home["result"], home["started"]) == ("H", "D", None)
    assert home["opponent"]["slug"] == "getafe"
    assert pp.parse_game_log(None, {}) == []


@pytest.fixture
def fake_espn(monkeypatch):
    live_scoreboard._CACHE.clear()
    base = pp._athlete_url(AID)

    def fake_get_json(url, params=None, ttl=0):
        if url == base:
            return {"athlete": {
                "displayName": "Raphinha", "position": {"displayName": "Forward"}, "jersey": "11", "age": 29,
                "displayDOB": "14/12/1996", "citizenship": "Brazil", "flag": {"href": "https://flag/bra.png"},
                "headshot": {"href": "https://img/raphinha.png"},
                "team": {"displayName": "Barcelona", "logos": [{"href": "https://a.espncdn.com/83.png"}]},
            }}
        if url == f"{base}/overview":
            return OVERVIEW
        if url == f"{base}/gamelog" and not params:
            return game_log([
                ev("100", "2026-11-30T20:00Z", "@", "Real Betis", "1", "3", "LALIGA", ["2", "0", "4"]),
            ], "esp.1", extra_leagues=["uefa.champions"])
        if url == f"{base}/gamelog" and params == {"league": "uefa.champions", "season": "2026"}:
            return game_log([
                ev("200", "2026-12-02T20:00Z", "vs", "Chelsea", "2", "0", "UCL", ["1", "1", "3"]),
                ev("100", "2026-11-30T20:00Z", "@", "Real Betis", "1", "3", "LALIGA", ["2", "0", "4"]),
            ], "uefa.champions")
        return None

    monkeypatch.setattr(pp, "get_json", fake_get_json)
    yield
    live_scoreboard._CACHE.clear()


def test_player_profile_merges_competitions(fake_espn):
    profile = pp.get_player_profile("espn-231050-raphinha")
    player = profile["player"]
    assert player["id"] == "espn-231050-raphinha" and player["team"]["slug"] == "barcelona"
    assert (player["position"], player["jersey"], player["nationality"]) == ("Forward", "11", "Brazil")
    assert [m["id"] for m in profile["matches"]] == ["200", "100"]  # merged, de-duplicated, newest first
    assert profile["matches"][0]["started"] is False and profile["matches"][1]["started"] is True
    assert profile["season"]["totals"]["goals"] == 13


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_player_endpoint(client, fake_espn):
    res = client.get("/api/v1/players/espn-231050-raphinha")
    assert res.status_code == 200, res.text
    assert res.json()["player"]["name"] == "Raphinha"


def test_player_endpoint_errors(client, monkeypatch):
    live_scoreboard._CACHE.clear()
    assert client.get("/api/v1/players/bad%20id!").status_code == 422
    monkeypatch.setattr(pp, "get_json", lambda *a, **k: None)
    res = client.get("/api/v1/players/espn-999")
    assert res.status_code == 503
    monkeypatch.setattr(pp, "get_json", lambda url, *a, **k: {} if url.endswith("/999") else None)
    assert client.get("/api/v1/players/espn-999").status_code == 404
    monkeypatch.setattr(pp, "search_espn_players_and_teams", lambda q, limit=5: {"players": []})
    assert client.get("/api/v1/players/nobody-at-all").status_code == 404


# ── Background cache warming ──

class FakeResponse:
    def __init__(self, status, payload=None):
        self.status_code = status
        self._payload = payload or {}

    def json(self):
        return self._payload


def test_forced_leaders_refresh_skips_cache_and_keeps_old_copy_on_failure(monkeypatch):
    live_scoreboard._CACHE.clear()
    league = wl.LEAGUES_BY_SLUG["premier-league"]
    responses = []
    monkeypatch.setattr(wl, "_session", lambda: type("S", (), {"get": lambda self, *a, **k: responses.pop(0)})())

    responses.append(FakeResponse(200, {"season": {"displayName": "2026-27 Premier League"}}))
    assert wl.fetch_league_leaders(league)["season"] == "2026-27 Premier League"
    assert wl.fetch_league_leaders(league)["season"] == "2026-27 Premier League"  # cached, no request
    responses.append(FakeResponse(500))
    assert wl.fetch_league_leaders(league, force=True) is None  # refresh failed...
    assert wl.fetch_league_leaders(league)["season"] == "2026-27 Premier League"  # ...old copy still served
    responses.append(FakeResponse(200, {"season": {"displayName": "2027-28 Premier League"}}))
    assert wl.fetch_league_leaders(league, force=True)["season"] == "2027-28 Premier League"
    assert responses == []
    live_scoreboard._CACHE.clear()


def test_warm_leaderboards_refreshes_every_league(monkeypatch):
    seen = []
    monkeypatch.setattr(cache_warmer, "fetch_league_leaders", lambda league, force=False: seen.append((league["slug"], force)) or {"players": []})
    assert cache_warmer.warm_leaderboards() == len(wl.WORLD_LEAGUES)
    assert sorted(s for s, _ in seen) == sorted(l["slug"] for l in wl.WORLD_LEAGUES)
    assert all(force for _, force in seen)
    assert cache_warmer.REFRESH_SECONDS < wl.CACHE_TTL_SECONDS


def test_warming_switch(monkeypatch):
    monkeypatch.setenv("WARM_CACHES", "0")
    assert not cache_warmer.warming_enabled()
    monkeypatch.setenv("WARM_CACHES", "1")
    assert cache_warmer.warming_enabled()
