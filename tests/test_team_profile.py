"""Team pages: real ESPN data for any club, merged across competitions (offline, fake ESPN)."""

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import live_scoreboard, team_profile as tp

TID = "5"


def team(tid, name):
    return {"id": tid, "displayName": name, "logos": [{"href": f"https://a.espncdn.com/{tid}.png"}]}


def event(eid, date, league_slug, league_name, home, away, hs=None, as_=None, state="post"):
    return {
        "id": eid,
        "date": date,
        "league": {"slug": league_slug, "shortName": league_name},
        "season": {"displayName": f"2026 {league_name}"},
        "competitions": [{
            "id": eid,
            "neutralSite": False,
            "venue": {"fullName": "La Bombonera"},
            "status": {"type": {"state": state, "completed": state == "post", "shortDetail": "FT" if state == "post" else "45'"}},
            "competitors": [
                {"homeAway": "home", "team": team(*home), "score": {"value": hs}},
                {"homeAway": "away", "team": team(*away), "score": {"value": as_}},
            ],
        }],
    }


BOCA = (TID, "Boca Juniors")
FAKE = {
    # ESPN's default league for Boca is a cup with nothing played yet; the next match reveals arg.1.
    "all/teams/5": {"team": {**team(*BOCA), "defaultLeague": {"slug": "conmebol.recopa"},
                             "nextEvent": [{"league": {"slug": "arg.1"}}]}},
    "all/teams/5/schedule?fixture": {"events": [
        event("9", "2026-12-07T01:00Z", "arg.1", "Argentine LPF", ("7", "Rosario Central"), BOCA, state="pre"),
    ]},
    "arg.1/teams/5/schedule": {"season": {"displayName": "2026 Argentine Liga Profesional"}, "events": [
        event("1", "2026-11-29T20:00Z", "arg.1", "Argentine LPF", BOCA, ("8", "Gimnasia"), 1, 0),
        event("2", "2026-11-02T20:00Z", "arg.1", "Argentine LPF", ("6", "River Plate"), BOCA, 2, 2),
    ]},
    "conmebol.sudamericana/teams/5/schedule": {"events": [
        event("3", "2026-11-21T22:00Z", "conmebol.sudamericana", "CONMEBOL Sudamericana", ("9", "Atletico-MG"), BOCA, 0, 2),
    ]},
    "arg.1/teams/5/schedule?fixture": {"events": [
        event("9", "2026-12-07T01:00Z", "arg.1", "Argentine LPF", ("7", "Rosario Central"), BOCA, state="pre"),
        event("10", "2026-12-14T20:00Z", "arg.1", "Argentine LPF", BOCA, ("11", "Racing Club"), state="pre"),
    ]},
    "arg.1/teams/5": {"team": {**team(*BOCA), "record": {"items": [{"stats": [
        {"name": "rank", "value": 2.0}, {"name": "gamesPlayed", "value": 16.0}, {"name": "wins", "value": 8.0},
        {"name": "ties", "value": 6.0}, {"name": "losses", "value": 2.0}, {"name": "pointsFor", "value": 22.0},
        {"name": "pointsAgainst", "value": 9.0}, {"name": "points", "value": 30.0},
    ]}]}}},
    "arg.1/teams/5/roster": {"athletes": [
        {"id": "20", "displayName": "Edinson Cavani", "jersey": "10", "position": {"abbreviation": "F"}, "age": 39, "citizenship": "Uruguay"},
        {"id": "21", "displayName": "Agustín Marchesín", "jersey": "1", "position": {"abbreviation": "G"}, "age": 38, "citizenship": "Argentina"},
    ]},
}


@pytest.fixture
def fake_espn(monkeypatch):
    calls = []

    def fake_get(path, params=None, ttl=0):
        key = path + ("?fixture" if params else "")
        calls.append(key)
        return FAKE.get(key)

    def fake_box(event_id, league_code="all"):
        if event_id != "1":
            return None
        return {"team_stats": [
            {"key": "possessionPct", "home": "64.5", "away": "35.5"},
            {"key": "totalShots", "home": "20", "away": "4"},
            {"key": "shotsOnTarget", "home": "6", "away": "1"},
        ]}

    live_scoreboard._CACHE.clear()
    monkeypatch.setattr(tp, "_resolve_espn_team", lambda slug: {"id": TID, "name": "Boca Juniors", "league": "conmebol.recopa"} if slug == "boca-juniors" else None)
    monkeypatch.setattr(tp, "_get_json", fake_get)
    monkeypatch.setattr(tp, "fetch_match_scorecard_detail", fake_box)
    yield calls
    live_scoreboard._CACHE.clear()


def test_domestic_league_found_when_default_league_is_a_cup():
    domestic, codes = tp.candidate_competitions(
        "conmebol.recopa", {"nextEvent": [{"league": {"slug": "arg.1"}}]}, []
    )
    assert domestic == "arg.1"
    assert codes[0] == "arg.1"
    assert "conmebol.recopa" in codes and "conmebol.libertadores" in codes and "conmebol.sudamericana" in codes
    assert "uefa.champions" not in codes


def test_english_club_checks_domestic_and_european_cups():
    domestic, codes = tp.candidate_competitions("eng.1", {}, [])
    assert domestic == "eng.1"
    assert {"eng.fa", "eng.league_cup", "uefa.champions"} <= set(codes)
    assert len(codes) <= tp.MAX_COMPETITIONS


def test_national_team_has_no_domestic_league():
    assert tp.candidate_competitions("fifa.world", {}, []) == (None, ["fifa.world"])


def test_team_profile_merges_competitions(fake_espn):
    p = tp.get_team_profile("boca-juniors")
    assert p["team"]["name"] == "Boca Juniors"
    assert p["team"]["league"] == {"code": "arg.1", "name": "Argentine LPF"}
    standing = p["team"]["standing"]
    assert standing["summary"] == "2nd in Argentine LPF" and standing["points"] == 30 and standing["draws"] == 6

    # Newest first, from the league and the continental cup, from Boca's point of view
    assert [(r["id"], r["venue"], r["goals_for"], r["goals_against"], r["result"]) for r in p["results"]] == [
        ("1", "H", 1, 0, "W"), ("3", "A", 2, 0, "W"), ("2", "A", 2, 2, "D"),
    ]
    assert p["results"][1]["competition"] == "CONMEBOL Sudamericana"
    assert p["summary"] == {"played": 3, "wins": 2, "draws": 1, "losses": 0, "goals_for": 5,
                            "goals_against": 2, "clean_sheets": 2, "form": ["D", "W", "W"]}

    # Fixtures are deduplicated, upcoming first, with no score
    assert [(f["id"], f["opponent"]["name"], f["live"], f["goals_for"]) for f in p["fixtures"]] == [
        ("9", "Rosario Central", False, None), ("10", "Racing Club", False, None),
    ]

    # Box-score figures only where ESPN published them; never invented
    assert p["results"][0]["stats"] == {"possession": 64.5, "shots": 20.0, "shots_conceded": 4.0, "shots_on_target": 6.0}
    assert p["results"][1]["stats"] is None
    assert p["match_stats"]["matches"] == 1 and p["match_stats"]["possession"] == 64.5

    assert [(s["name"], s["position"]) for s in p["squad"]] == [("Agustín Marchesín", "Goalkeeper"), ("Edinson Cavani", "Forward")]
    assert p["squad"][1]["id"] == "espn-20-edinson-cavani"


def test_team_profile_is_cached(fake_espn):
    tp.get_team_profile("boca-juniors")
    first = len(fake_espn)
    tp.get_team_profile("boca-juniors")
    assert len(fake_espn) == first


def test_live_fixture_keeps_its_score(monkeypatch, fake_espn):
    live = event("9", "2026-12-07T01:00Z", "arg.1", "Argentine LPF", ("7", "Rosario Central"), BOCA, 1, 0, state="in")
    monkeypatch.setitem(FAKE, "all/teams/5/schedule?fixture", {"events": [live]})
    monkeypatch.setitem(FAKE, "arg.1/teams/5/schedule?fixture", {"events": [live]})
    fixture = tp.get_team_profile("boca-juniors")["fixtures"][0]
    assert fixture["live"] is True and fixture["goals_for"] == 0 and fixture["goals_against"] == 1
    assert fixture["status_detail"] == "45'"


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_team_endpoint(client, fake_espn):
    res = client.get("/api/v1/teams/boca-juniors")
    assert res.status_code == 200, res.text
    assert res.json()["team"]["standing"]["rank"] == 2


def test_team_endpoint_unknown_team_is_404(client, fake_espn):
    assert client.get("/api/v1/teams/not-a-real-team").status_code == 404


def test_team_endpoint_rejects_bad_slugs(client, fake_espn):
    assert client.get("/api/v1/teams/Bad%20Slug").status_code == 422


def test_team_endpoint_503_when_espn_is_down(client, monkeypatch, fake_espn):
    monkeypatch.setattr(tp, "_get_json", lambda *a, **k: None)
    assert client.get("/api/v1/teams/boca-juniors").status_code == 503
