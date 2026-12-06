"""League pages: standings, matchdays, results/fixtures and leaders from ESPN (offline, fake ESPN)."""

from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import live_scoreboard, league_profile as lp
from backend.services.league_profile import ESPN_SITE_BASE, ESPN_STANDINGS_BASE


def entry(rank, name, played, w, d, l, gf, ga, pts, note=None):
    stats = [
        {"name": "rank", "value": rank}, {"name": "gamesPlayed", "value": played}, {"name": "wins", "value": w},
        {"name": "ties", "value": d}, {"name": "losses", "value": l}, {"name": "pointsFor", "value": gf},
        {"name": "pointsAgainst", "value": ga}, {"name": "points", "value": pts},
    ]
    out = {"team": {"displayName": name, "logos": [{"href": f"https://a.espncdn.com/{name}.png"}]}, "stats": stats}
    if note:
        out["note"] = note
    return out


def event(eid, date, home, away, state, hs=None, as_=None):
    return {
        "id": eid,
        "date": date,
        "competitions": [{
            "venue": {"fullName": "Stadium"},
            "status": {"type": {"state": state, "completed": state == "post", "shortDetail": {"pre": "", "in": "63'", "post": "FT"}[state]}},
            "competitors": [
                {"homeAway": "home", "team": {"displayName": home}, "score": str(hs) if hs is not None else "0", "winner": (hs or 0) > (as_ or 0)},
                {"homeAway": "away", "team": {"displayName": away}, "score": str(as_) if as_ is not None else "0"},
            ],
        }],
    }


UCL_NOTE = {"color": "#81D6AC", "description": "Champions League"}
STANDINGS = {
    "children": [
        {"name": "Eastern Conference", "standings": {"entries": [
            entry(2, "Inter Miami", 30, 18, 6, 6, 60, 40, 60),
            entry(1, "FC Cincinnati", 30, 20, 5, 5, 55, 30, 65, note=UCL_NOTE),
        ]}},
        {"name": "Western Conference", "standings": {"entries": [
            entry(1, "LA Galaxy", 30, 19, 4, 7, 58, 35, 61),
        ]}},
    ]
}


def test_parse_standings_keeps_groups_order_and_notes():
    groups = lp.parse_standings(STANDINGS)
    assert [g["name"] for g in groups] == ["Eastern Conference", "Western Conference"]
    east = groups[0]["rows"]
    assert [r["team"]["name"] for r in east] == ["FC Cincinnati", "Inter Miami"]
    top = east[0]
    assert (top["played"], top["wins"], top["draws"], top["losses"], top["points"]) == (30, 20, 5, 5, 65)
    assert top["goal_difference"] == 25  # computed from goals for and against
    assert top["note"] == {"description": "Champions League", "color": "#81D6AC"}
    assert east[1]["note"] is None
    assert top["team"]["slug"] == "fc-cincinnati"


def test_parse_standings_single_table_and_empty():
    single = {"standings": {"entries": [entry(1, "Arsenal", 14, 10, 3, 1, 30, 10, 33)]}}
    assert lp.parse_standings(single)[0]["rows"][0]["team"]["name"] == "Arsenal"
    assert lp.parse_standings(None) == []
    assert lp.parse_standings({"children": []}) == []


def test_matchdays_from_league_calendar_picks_nearest_dates():
    calendar = [f"2026-{m:02d}-{d:02d}T08:00Z" for m, d in [(11, 1), (11, 8), (11, 22), (11, 29), (12, 6), (12, 13), (12, 20), (12, 27), (1, 3)]]
    assert lp.matchdays(calendar, "20261206") == ["20261122", "20261129", "20261206", "20261213", "20261220", "20261227"]


def test_matchdays_for_cup_calendar_scans_a_window():
    cup = [{"label": "League Phase", "startDate": "2026-09-01T00:00Z", "endDate": "2027-01-30T00:00Z"}]
    days = lp.matchdays(cup, "20261206")
    assert len(days) == lp.SCAN_DAYS_BACK + lp.SCAN_DAYS_AHEAD + 1
    assert days[0] == "20261122" and days[-1] == "20261216" and "20261206" in days


def test_parse_match_only_scores_started_games():
    pre = lp.parse_match(event("1", "2026-12-07T15:00Z", "Arsenal", "Chelsea", "pre"))
    assert pre["home"]["score"] is None and pre["away"]["score"] is None and not pre["completed"]
    post = lp.parse_match(event("2", "2026-11-30T15:00Z", "Arsenal", "Chelsea", "post", 2, 1))
    assert (post["home"]["score"], post["away"]["score"], post["completed"]) == (2, 1, True)
    assert post["home"]["winner"] and post["status_detail"] == "FT"
    assert lp.parse_match({"id": "3", "competitions": []}) is None


TODAY = datetime.now(timezone.utc).strftime("%Y%m%d")


@pytest.fixture
def fake_espn(monkeypatch):
    live_scoreboard._CACHE.clear()
    calls = []

    def fake_get_json(url, params=None, ttl=0):
        calls.append((url, params))
        if url == f"{ESPN_STANDINGS_BASE}/usa.1/standings":
            return STANDINGS
        if url == f"{ESPN_SITE_BASE}/usa.1/scoreboard" and not params:
            return {
                "leagues": [{"season": {"displayName": "2026 MLS"}, "logos": [{"href": "https://a.espncdn.com/mls.png"}],
                             "calendar": ["2026-01-01T00:00Z", f"{TODAY[:4]}-{TODAY[4:6]}-{TODAY[6:]}T00:00Z", "2099-01-01T00:00Z"]}],
                "events": [event("10", "2026-12-06T20:00Z", "Inter Miami", "LA Galaxy", "in", 1, 1)],
            }
        if url == f"{ESPN_SITE_BASE}/usa.1/scoreboard":
            day = params["dates"]
            if day == "20260101":
                return {"events": [event("11", "2026-01-01T20:00Z", "FC Cincinnati", "Inter Miami", "post", 3, 0)]}
            if day == "20990101":
                return {"events": [event("12", "2099-01-01T20:00Z", "LA Galaxy", "FC Cincinnati", "pre")]}
            return {"events": []}
        return None

    def fake_leaders(league, force=False):
        return {"season": "2026", "players": [
            {"name": "Lionel Messi", "player_slug": "espn-45843-lionel-messi", "club": "Inter Miami", "team_logo": "", "goals": 20, "assists": 12, "appearances": 28},
            {"name": "Denis Bouanga", "player_slug": "espn-1-denis-bouanga", "club": "LAFC", "team_logo": "", "goals": 22, "assists": 3, "appearances": 30},
        ]}

    monkeypatch.setattr(lp, "get_json", fake_get_json)
    monkeypatch.setattr(lp, "fetch_league_leaders", fake_leaders)
    yield calls
    live_scoreboard._CACHE.clear()


def test_league_profile_splits_live_results_and_fixtures(fake_espn):
    profile = lp.get_league_profile("mls")
    assert profile["league"]["name"] == "MLS" and profile["league"]["season"] == "2026 MLS"
    assert profile["league"]["logo"] == "https://a.espncdn.com/mls.png"
    assert [m["id"] for m in profile["live"]] == ["10"]
    assert [m["id"] for m in profile["results"]] == ["11"]
    assert [m["id"] for m in profile["fixtures"]] == ["12"]
    assert len(profile["standings"]) == 2
    assert [p["name"] for p in profile["leaders"]["goals"]] == ["Denis Bouanga", "Lionel Messi"]
    assert [p["value"] for p in profile["leaders"]["assists"]] == [12, 3]
    # A second call is served from the cache.
    before = len(fake_espn)
    lp.get_league_profile("mls")
    assert len(fake_espn) == before


def test_unknown_league_raises():
    with pytest.raises(lp.LeagueNotFound):
        lp.get_league_profile("sunday-league")


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_league_endpoint(client, fake_espn):
    res = client.get("/api/v1/leagues/mls")
    assert res.status_code == 200, res.text
    assert res.json()["standings"][0]["rows"][0]["team"]["name"] == "FC Cincinnati"


def test_league_endpoint_errors(client, monkeypatch):
    live_scoreboard._CACHE.clear()
    assert client.get("/api/v1/leagues/sunday-league").status_code == 404
    assert client.get("/api/v1/leagues/Bad%20Slug").status_code == 422
    monkeypatch.setattr(lp, "get_json", lambda *a, **k: None)
    monkeypatch.setattr(lp, "fetch_league_leaders", lambda league, force=False: None)
    res = client.get("/api/v1/leagues/mls")
    assert res.status_code == 503
    assert "unavailable" in res.json()["detail"]
