"""Unit & Integration Tests for Premier League FastAPI Microservice (tests/test_api.py)."""

import pytest
from fastapi.testclient import TestClient
from backend.main import app
from data_ingestion.fetch_referee_data import calculate_referee_strictness, get_enriched_referee_df
from tests.conftest import register_user


@pytest.fixture
def client():
    """Provides a TestClient context with lifespan initialization."""
    with TestClient(app) as test_client:
        yield test_client


def test_health_check(client: TestClient):
    """Verifies that the /api/v1/health endpoint confirms all models are loaded."""
    response = client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "healthy"
    assert data["models_loaded"]["transfer_model"] is True
    assert data["models_loaded"]["match_model"] is True
    assert data["models_loaded"]["scouting_model"] is True
    assert data["models_loaded"]["match_model_real"] is True
    assert data["data_provenance"]["match_predictor"].startswith("real")
    for key in ("players_transfer_values_scouting", "leaderboards_match_logs", "opposition_conceded"):
        assert data["data_provenance"][key].startswith("real"), key
    assert not any(v.startswith("synthetic") for v in data["data_provenance"].values())


def test_get_players(client: TestClient):
    """Verifies that /api/v1/players returns player records."""
    response = client.get("/api/v1/players")
    assert response.status_code == 200
    players = response.json()
    assert isinstance(players, list)
    assert len(players) >= 300  # a full real Premier League season
    first = players[0]
    for field in ("goals", "assists", "minutes_played", "appearances", "starts", "market_value_eur_m", "season_label"):
        assert field in first
    # Columns the real source does not have must not be served (they used to be invented).
    for field in ("shots", "pass_completion", "dribbles", "tackles_interceptions", "expected_goals"):
        assert field not in first
    # Photos come from the same dataset (Transfermarkt portraits); placeholders are left out.
    by_name = {p["name"]: p for p in players}
    assert by_name["Virgil van Dijk"]["photo"].startswith("https://img.a.transfermarkt.technology/portrait/")
    with_photo = [p for p in players if p.get("photo")]
    assert len(with_photo) > 0.9 * len(players)
    assert not any("/default." in p["photo"] for p in with_photo)


def test_get_clubs(client: TestClient):
    """Verifies that /api/v1/clubs returns Premier League clubs."""
    response = client.get("/api/v1/clubs")
    assert response.status_code == 200
    clubs = response.json()
    assert "Arsenal" in clubs
    assert "Manchester City" in clubs


def test_predict_transfer_value(client: TestClient):
    """Tests transfer value prediction endpoint."""
    payload = {
        "age": 24,
        "goals": 22,
        "assists": 9,
        "minutes_played": 2800,
        "position": "FW",
    }
    response = client.post("/api/v1/predict/transfer-value", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["valuation_eur_m"] > 20.0
    assert data["position"] == "FW"
    assert len(data["historical_trend"]) > 0
    assert data["evaluation"]["split"] == "chronological"
    assert data["r2_score"] == round(data["evaluation"]["test_r2"], 3)


def test_predict_match_outcome(client: TestClient):
    """Tests match outcome prediction endpoint with XGBoost & referee impact."""
    payload = {
        "home_team": "Manchester City",
        "away_team": "Everton",
        "home_possession": 68.0,
        "home_shots": 20,
        "away_shots": 5,
        "home_goals": 3,
        "away_goals": 0,
        "home_form_points": 13.0,
        "away_form_points": 4.0,
        "referee_name": "Anthony Taylor",
        "referee_yellows_per_game": 4.62,
        "referee_strictness_index": 6.50,
    }
    response = client.post("/api/v1/predict/match-outcome", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert data["predicted_outcome"] == "Home Win"
    assert "probabilities" in data
    assert "Home Win" in data["probabilities"]
    assert "referee_impact" in data
    assert data["referee_impact"]["strictness_index"] == 6.50


def test_scout_twin_by_name(client: TestClient):
    """Tests player scouting and twin lookup endpoint."""
    payload = {"player_name": "Saka"}
    response = client.post("/api/v1/predict/scout-twin", json=payload)
    assert response.status_code == 200
    data = response.json()
    assert "Bukayo Saka" in data["target_player"]
    assert len(data["top_twins"]) == 5
    assert len(data["all_cluster_points"]) > 0
    assert data["scouting_metrics"] == ["goals_per_90", "assists_per_90", "cards_per_90"]


def test_scout_twin_goalkeeper_not_in_pool(client: TestClient):
    """Goalkeepers are real players but are left out of outfield clustering; the API says so."""
    response = client.post("/api/v1/predict/scout-twin", json={"player_name": "Jordan Pickford"})
    assert response.status_code == 404
    assert "scouting pool" in response.json()["detail"]


def test_scout_twin_custom_profile(client: TestClient):
    response = client.post(
        "/api/v1/predict/scout-twin",
        json={"goals": 20, "assists": 5, "minutes_played": 2700, "yellow_cards": 2},
    )
    assert response.status_code == 200
    assert response.json()["target_metrics"]["goals_per_90"] == round(20 * 90 / 2700, 3)


# =====================================================================
# Tests for New Feature Suites
# =====================================================================

def test_get_fixtures(client: TestClient):
    """Verifies that /api/v1/fixtures returns scheduled/live fixtures with referee and lineups."""
    response = client.get("/api/v1/fixtures")
    assert response.status_code == 200
    data = response.json()
    assert "fixtures" in data
    assert data["total_fixtures"] >= 5
    first_fix = data["fixtures"][0]
    assert "kickoff_time" in first_fix
    assert "home_team" in first_fix
    assert "away_team" in first_fix
    assert "referee" in first_fix
    assert "yellow_cards_per_game" in first_fix["referee"]
    assert "referee_strictness_index" in first_fix["referee"]
    assert first_fix["home_win_prob"] > 0


def test_filtered_player_stats(client: TestClient):
    """Verifies that /api/v1/players/stats/filtered correctly filters by sample size and minutes."""
    response = client.get("/api/v1/players/stats/filtered?sample_size=last_5&min_minutes=45&started_only=true")
    assert response.status_code == 200
    data = response.json()
    assert "filters_applied" in data
    assert data["filters_applied"]["sample_size"] == "last_5"
    assert len(data["players"]) > 0
    first_p = data["players"][0]
    assert "goals_per_90" in first_p
    assert "shots_per_90" not in first_p
    # Every counted match is a real start with 45+ minutes, at most 5 per player.
    for player in data["players"]:
        assert player["matches_filtered"] <= 5
        assert player["starts"] == player["matches_filtered"]
        assert all(log["started"] and log["minutes_played"] >= 45 for log in player["logs_preview"])


def test_filtered_player_stats_venue_split(client: TestClient):
    home = client.get("/api/v1/players/stats/filtered?venue=home").json()
    for player in home["players"][:20]:
        assert all(log["venue"] == "H" for log in player["logs_preview"])


def test_opposition_against_stats(client: TestClient):
    """Verifies that /api/v1/opposition-against returns positional conceded tactical vectors."""
    # Test all clubs
    response = client.get("/api/v1/opposition-against")
    assert response.status_code == 200
    data = response.json()
    assert "Arsenal" in data

    # Test single club
    club_res = client.get("/api/v1/opposition-against?club=Arsenal")
    assert club_res.status_code == 200
    club_data = club_res.json()
    assert "positions" in club_data
    assert "formations" in club_data
    assert "ST" in club_data["positions"]
    assert "goals_conceded_per_game" in club_data["positions"]["ST"]
    assert club_data["matches"] == 38
    assert 0 <= club_data["overall_defensive_rating"] <= 10
    # Goals conceded to all roles cannot exceed the goals the club actually conceded.
    role_goals = sum(v["goals_conceded_total"] for v in club_data["positions"].values())
    assert role_goals <= round(club_data["goals_conceded_per_game"] * club_data["matches"])
    # The rest are own goals, goalkeepers and unknown positions, so the parts add up to the total.
    assert role_goals + club_data["other_goals_conceded"] == club_data["goals_conceded_total"]
    assert club_data["overall"]["goals_conceded"] == club_data["goals_conceded_total"]
    assert club_data["home"]["matches"] + club_data["away"]["matches"] == club_data["matches"]
    assert club_data["home"]["clean_sheets"] + club_data["away"]["clean_sheets"] == club_data["overall"]["clean_sheets"]
    matches = club_data["matches_list"]
    assert len(matches) == 38 and sum(m["goals_against"] for m in matches) == club_data["goals_conceded_total"]
    assert matches == sorted(matches, key=lambda m: m["date"])
    # League context: ranks 1-20 per role, and every club's rank is unique.
    all_clubs = data.values()
    for role in ("ST", "CB"):
        assert sorted(c["positions"][role]["league_rank"] for c in all_clubs) == list(range(1, 21))
        assert all(c["positions"][role]["league_average_per_game"] == club_data["positions"][role]["league_average_per_game"] for c in all_clubs)
    assert sorted(c["goals_conceded_rank"] for c in all_clubs) == list(range(1, 21))
    # Top scorers against: real opposing players with goals or assists, photo attached when known.
    top = club_data["top_scorers_against"]
    assert top and all(p["club"] != "Arsenal" and p["goals"] + p["assists"] > 0 for p in top)
    assert "photo" in top[0]
    assert club_data["league"]["code"] == "GB1" and club_data["league"]["clubs"] == 20


def test_opposition_leagues_index(client: TestClient):
    """The league picker lists the Premier League first, then the other domestic leagues with clubs."""
    leagues = client.get("/api/v1/opposition/leagues").json()
    codes = [lg["code"] for lg in leagues]
    assert codes[0] == "GB1" and leagues[0]["has_shots"] is True
    assert {"ES1", "L1", "IT1", "FR1", "BRA1", "MLS1"} <= set(codes)
    assert len(codes) == len(set(codes)) >= 25
    for lg in leagues:
        assert lg["season"] and lg["matches"] > 0 and len(lg["clubs"]) >= 8, lg["code"]
        names = [c["name"] for c in lg["clubs"]]
        assert names == sorted(names, key=str.lower) and len(set(names)) == len(names)
    pl = {c["name"]: c["espn_slug"] for c in leagues[0]["clubs"]}
    assert pl["Arsenal"] == "arsenal"
    laliga = {c["name"]: c["espn_slug"] for c in next(lg for lg in leagues if lg["code"] == "ES1")["clubs"]}
    assert "Barcelona" in laliga and laliga["Barcelona"].startswith("espn-") and laliga["Barcelona"].endswith("-barcelona")


def test_opposition_profile_for_other_leagues(client: TestClient):
    """Clubs from other leagues get the same profile, ranked within their own league."""
    index = {lg["code"]: lg for lg in client.get("/api/v1/opposition/leagues").json()}
    laliga = index["ES1"]
    res = client.get("/api/v1/opposition-against", params={"league": "ES1", "club": "Barcelona"})
    assert res.status_code == 200
    data = res.json()
    n_clubs = len(laliga["clubs"])
    assert data["league"] == {"code": "ES1", "name": laliga["name"], "country": "Spain", "clubs": n_clubs, "has_shots": False}
    assert data["club"] == "Barcelona" and data["season"] == laliga["season"]
    assert data["matches"] == 2 * (n_clubs - 1)
    assert 1 <= data["goals_conceded_rank"] <= n_clubs
    role_goals = sum(v["goals_conceded_total"] for v in data["positions"].values())
    assert role_goals + data["other_goals_conceded"] == data["goals_conceded_total"]
    assert sum(m["goals_against"] for m in data["matches_list"]) == data["goals_conceded_total"]
    assert data["top_scorers_against"] and all(p["club"] != "Barcelona" for p in data["top_scorers_against"])
    assert "shots_conceded_per_game" not in data

    # Ranks are within the league: 1..n for every role.
    everyone = client.get("/api/v1/opposition-against", params={"league": "ES1"}).json()
    assert sorted(c["positions"]["ST"]["league_rank"] for c in everyone.values()) == list(range(1, n_clubs + 1))

    # Accent- and case-insensitive club lookup; unknown leagues and clubs are 404s.
    assert client.get("/api/v1/opposition-against", params={"league": "es1", "club": "atletico madrid"}).status_code == 200
    assert client.get("/api/v1/opposition-against", params={"league": "XX9", "club": "Barcelona"}).status_code == 404
    assert client.get("/api/v1/opposition-against", params={"league": "ES1", "club": "Arsenal"}).status_code == 404

    # Every league's every club has a usable profile.
    for code, lg in index.items():
        if code == "GB1":
            continue
        name = lg["clubs"][0]["name"]
        prof = client.get("/api/v1/opposition-against", params={"league": code, "club": name}).json()
        assert prof["club"] == name and prof["matches"] >= 5 and prof["league"]["code"] == code


def test_h2h_snapshot(client: TestClient):
    """H2H comes from real Premier League results, is deterministic, and invents no player props."""
    response = client.get("/api/v1/h2h/Arsenal/Chelsea")
    assert response.status_code == 200
    data = response.json()
    assert data["home_team"] == "Arsenal"
    assert data["away_team"] == "Chelsea"
    assert data["data_source"] == "football-data.co.uk"
    assert data["total_matches_analyzed"] == 10
    assert data["home_wins"] + data["draws"] + data["away_wins"] == 10
    assert data["top_player_props"] == []
    assert "football-data.co.uk" in data["data_note"]

    # Same request, same answer (the old version seeded an RNG from hash(), which changes per process)
    assert client.get("/api/v1/h2h/Arsenal/Chelsea").json() == data

    # Perspective flips cleanly when the clubs are swapped
    flipped = client.get("/api/v1/h2h/Chelsea/Arsenal").json()
    assert flipped["home_wins"] == data["away_wins"]
    assert flipped["away_wins"] == data["home_wins"]


def test_h2h_without_meetings_reports_zero(client: TestClient):
    """Clubs that never met in the Premier League data return an empty record, not made-up numbers."""
    data = client.get("/api/v1/h2h/Arsenal/Derby%20County").json()
    assert data["total_matches_analyzed"] == 0
    assert data["home_win_rate"] == 0.0
    assert data["data_source"] == "none"


def test_leaderboards(client: TestClient):
    """Verifies that /api/v1/leaderboards returns ranked players across categories."""
    for category in ["goals", "assists", "goal_contributions", "yellow_cards", "market_value_eur_m"]:
        response = client.get(f"/api/v1/leaderboards?category={category}&limit=10")
        assert response.status_code == 200
        data = response.json()
        assert len(data["leaders"]) == 10
        assert data["leaders"][0]["rank"] == 1
        # Descending order check
        assert data["leaders"][0]["stat_value"] >= data["leaders"][1]["stat_value"]
        assert data["season"] == "2025/26"


def test_leaderboards_reject_categories_without_real_data(client: TestClient):
    for category in ["expected_goals", "tackles", "fouls_committed", "shots_on_target"]:
        assert client.get(f"/api/v1/leaderboards?category={category}").status_code == 400


def test_alert_endpoints_require_sign_in(client: TestClient):
    """Alert sending, subscribing, triggering and logs are closed to anonymous callers."""
    assert client.post("/api/v1/alerts/telegram/test", json={"chat_id": "123456789"}).status_code == 401
    assert client.post(
        "/api/v1/inplay/fouls/subscribe", json={"chat_id": "987654321", "foul_threshold": 3}
    ).status_code == 401
    assert client.post("/api/v1/inplay/fouls/trigger?player_name=Kai%20Havertz").status_code == 401
    assert client.get("/api/v1/alerts/logs").status_code == 401


def test_telegram_alert_and_inplay_subscribe(client: TestClient, monkeypatch):
    """Signed-in users can test, subscribe and trigger; client-supplied bot tokens are ignored."""
    user = register_user(client)
    sent = []

    def fake_send(chat_id, message, bot_token=None):
        sent.append({"chat_id": chat_id, "message": message, "bot_token": bot_token})
        return {"alert_id": "a1", "status": "simulated_success", "timestamp": "2026-12-06T00:00:00Z"}

    monkeypatch.setattr("backend.main.send_telegram_alert", fake_send)
    test_res = client.post(
        "/api/v1/alerts/telegram/test",
        json={"chat_id": "123456789", "bot_token": "attacker-token", "message": "spam"},
        headers=user["headers"],
    )
    assert test_res.status_code == 200
    assert sent[-1]["bot_token"] is None
    assert "spam" not in sent[-1]["message"]

    sub_res = client.post(
        "/api/v1/inplay/fouls/subscribe",
        json={"chat_id": "987654321", "foul_threshold": 3, "player_name": "Kai Havertz"},
        headers=user["headers"],
    )
    assert sub_res.status_code == 200
    sub_data = sub_res.json()
    assert sub_data["status"] == "subscribed"
    assert sub_data["foul_threshold"] == 3

    trig_res = client.post(
        "/api/v1/inplay/fouls/trigger?player_name=Kai%20Havertz&club=Arsenal&fouls=3&minute=64",
        headers=user["headers"],
    )
    assert trig_res.status_code == 200
    trig_data = trig_res.json()
    assert trig_data["status"] == "evaluated"
    assert trig_data["scope"] == "own_subscriptions"
    assert trig_data["alerts_dispatched"] >= 1


def test_invalid_telegram_chat_id_rejected(client: TestClient):
    user = register_user(client)
    res = client.post("/api/v1/alerts/telegram/test", json={"chat_id": "not a chat"}, headers=user["headers"])
    assert res.status_code == 422


def test_foul_trigger_only_reaches_own_subscriptions(client: TestClient):
    """A user's simulated foul must not alert other users' chats; the admin key broadcasts."""
    alice = register_user(client)
    bob = register_user(client)
    client.post(
        "/api/v1/inplay/fouls/subscribe",
        json={"chat_id": "111111111", "foul_threshold": 1, "player_name": "ANY_PLAYER"},
        headers=alice["headers"],
    )

    bob_trigger = client.post(
        "/api/v1/inplay/fouls/trigger?player_name=Declan%20Rice&fouls=5", headers=bob["headers"]
    ).json()
    assert all(d.get("chat_id") != "111111111" for d in bob_trigger["details"])

    alice_trigger = client.post(
        "/api/v1/inplay/fouls/trigger?player_name=Declan%20Rice&fouls=5", headers=alice["headers"]
    ).json()
    assert any(d.get("chat_id") == "111111111" for d in alice_trigger["details"])


def test_admin_key_broadcasts_trigger(client: TestClient, monkeypatch):
    monkeypatch.setenv("ADMIN_API_KEY", "test-admin-key")
    user = register_user(client)
    wrong = client.post(
        "/api/v1/inplay/fouls/trigger?player_name=X&fouls=1",
        headers={**user["headers"], "X-Admin-Key": "nope"},
    ).json()
    assert wrong["scope"] == "own_subscriptions"
    admin = client.post(
        "/api/v1/inplay/fouls/trigger?player_name=X&fouls=1",
        headers={**user["headers"], "X-Admin-Key": "test-admin-key"},
    ).json()
    assert admin["scope"] == "all_subscribers"


def test_alert_logs_scoped_to_owner(client: TestClient):
    alice = register_user(client)
    bob = register_user(client)
    client.post(
        "/api/v1/inplay/fouls/subscribe",
        json={"chat_id": "222222222", "foul_threshold": 2},
        headers=alice["headers"],
    )
    bob_logs = client.get("/api/v1/alerts/logs", headers=bob["headers"]).json()
    assert all(s["chat_id"] != "222222222" for s in bob_logs["subscriptions"])
    alice_logs = client.get("/api/v1/alerts/logs", headers=alice["headers"]).json()
    assert any(s["chat_id"] == "222222222" for s in alice_logs["subscriptions"])


def test_referee_strictness_calculation():
    """Unit test for referee strictness formula bounds."""
    # Mild referee
    mild = calculate_referee_strictness(3.2, 0.05, 18.0)
    assert 1.0 <= mild <= 5.0

    # Strict referee
    strict = calculate_referee_strictness(5.2, 0.25, 25.0)
    assert 6.0 <= strict <= 10.0

    # DataFrame check
    df = get_enriched_referee_df()
    assert len(df) >= 15
    assert "referee_strictness_index" in df.columns


def test_global_leagues(client: TestClient):
    """Verifies /api/v1/global/leagues returns multi-league catalog."""
    res = client.get("/api/v1/global/leagues")
    assert res.status_code == 200
    data = res.json()
    assert "leagues" in data
    slugs = [l["slug"] for l in data["leagues"]]
    assert "premier-league" in slugs
    assert "championship" in slugs
    assert "la-liga" in slugs


def test_global_fixtures(client: TestClient):
    """Verifies /api/v1/global/fixtures returns competitions accordion with referee ratings."""
    res = client.get("/api/v1/global/fixtures?date=2026-11-06")
    assert res.status_code == 200
    data = res.json()
    assert data["total_matches"] >= 5
    assert len(data["competitions"]) >= 3
    # Check referee data presence
    first_match = data["competitions"][0]["matches"][0]
    assert "referee_name" in first_match
    assert "referee_yellows" in first_match


def test_global_league_standings(client: TestClient):
    """Verifies /api/v1/global/league/{slug}/standings returns 3-column layout data."""
    res = client.get("/api/v1/global/league/championship/standings")
    assert res.status_code == 200
    data = res.json()
    assert "standings" in data
    assert "fixtures" in data
    assert "stat_categories" in data
    assert len(data["standings"]) >= 10
    assert len(data["stat_categories"]) >= 10


def test_global_team_stats(client: TestClient):
    """Verifies /api/v1/global/team/{slug}/stats returns timeline logs and against metrics."""
    res = client.get("/api/v1/global/team/derby-county/stats?venue=all&history=last_30")
    assert res.status_code == 200
    data = res.json()
    assert data["team"]["name"] == "Derby County"
    assert "match_history" in data
    assert "team_stats" in data
    assert "against_stats" in data
    assert len(data["match_history"]) >= 10


def test_global_player_stats(client: TestClient):
    """Verifies /api/v1/global/player/{id}/stats returns 10-axis radar and match logs."""
    res = client.get("/api/v1/global/player/lamine-yamal/stats?history=last_75")
    assert res.status_code == 200
    data = res.json()
    assert data["player"]["name"] == "Lamine Yamal"
    assert "radar" in data
    assert "Goals" in data["radar"]
    assert "Dribbles" in data["radar"]
    assert len(data["match_history"]) >= 5


def test_global_search(client: TestClient):
    """Verifies /api/v1/global/search autocomplete returns both players and teams."""
    res = client.get("/api/v1/global/search?q=lamine")
    assert res.status_code == 200
    data = res.json()
    assert len(data["players"]) >= 1
    assert any("Lamine Yamal" in p["name"] for p in data["players"])

    res_team = client.get("/api/v1/global/search?q=derby")
    assert res_team.status_code == 200
    data_team = res_team.json()
    assert len(data_team["teams"]) >= 1


def test_live_news_feed(client: TestClient):
    """Verifies /api/v1/news/live returns aggregated live football headlines."""
    res = client.get("/api/v1/news/live")
    assert res.status_code == 200
    data = res.json()
    assert isinstance(data, list)
    assert len(data) >= 5
    first = data[0]
    assert "headline" in first
    assert "category" in first
    assert "club" in first
    assert "source" in first
    assert "timestamp" in first

    # Also test global news alias
    res_global = client.get("/api/v1/global/news")
    assert res_global.status_code == 200
    assert len(res_global.json()) >= 5


def test_referees_endpoint(client: TestClient):
    """Verifies /api/v1/referees returns official referee telemetry."""
    res = client.get("/api/v1/referees")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "success"
    assert isinstance(data["referees"], list)
    assert len(data["referees"]) >= 15
    first = data["referees"][0]
    assert "referee_name" in first
    assert "referee_strictness_index" in first


def test_tactical_simulation_endpoint(client: TestClient):
    """Verifies /api/v1/simulation/tactical computes pre/post-sub impact."""
    res = client.post(
        "/api/v1/simulation/tactical",
        json={
            "minute": 68,
            "home_team": "Arsenal",
            "away_team": "Chelsea",
            "home_score": 1,
            "away_score": 1,
            "sub_in": "Leandro Trossard",
            "sub_out": "Gabriel Martinelli",
            "formation": "4-2-3-1",
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "success"
    assert data["sub_in"] == "Leandro Trossard"
    assert "projected_xg_delta" in data
    assert "win_probability_shift" in data


def test_inplay_foul_trigger_persists_in_matches(client: TestClient):
    """Verifies POST /api/v1/inplay/fouls/trigger mutates GET /api/v1/inplay/matches state."""
    res_before = client.get("/api/v1/inplay/matches")
    assert res_before.status_code == 200
    matches_before = res_before.json()
    stateful_match = next(m for m in matches_before if m.get("fixture") == "Arsenal vs Chelsea")
    target_player = stateful_match["players"][0]
    next_fouls = target_player["fouls"] + 1

    user = register_user(client)
    res_trig = client.post(
        f"/api/v1/inplay/fouls/trigger?player_name={target_player['name']}&club={target_player['club']}&fouls={next_fouls}&minute=74",
        headers=user["headers"],
    )
    assert res_trig.status_code == 200

    res_after = client.get("/api/v1/inplay/matches")
    assert res_after.status_code == 200
    updated_match = next(m for m in res_after.json() if m.get("fixture") == "Arsenal vs Chelsea")
    updated_player = updated_match["players"][0]
    assert updated_player["fouls"] == next_fouls
    assert updated_player["threshold_breached"] is (next_fouls >= 2)


def test_live_scoreboard_and_universal_player_search(client: TestClient):
    """Verifies /api/v1/live/scoreboard structure and broad player search across CSV + global directory."""
    res_sb = client.get("/api/v1/live/scoreboard")
    assert res_sb.status_code == 200
    sb = res_sb.json()
    assert "selected_date" in sb
    assert "matches" in sb
    assert "competitions" in sb
    assert isinstance(sb["matches"], list)

    res_search = client.get("/api/v1/global/search?q=Pickford")
    assert res_search.status_code == 200
    hits = res_search.json()
    assert len(hits["players"]) >= 1


def _fake_espn_event(event_id: str, kickoff_iso: str, home: str, away: str) -> dict:
    return {
        "id": event_id,
        "date": kickoff_iso,
        "name": f"{away} at {home}",
        "competitions": [
            {
                "competitors": [
                    {"homeAway": "home", "score": "0", "team": {"id": f"{event_id}1", "displayName": home}},
                    {"homeAway": "away", "score": "0", "team": {"id": f"{event_id}2", "displayName": away}},
                ],
                "status": {"type": {"state": "pre", "shortDetail": "Scheduled"}},
            }
        ],
    }


def test_live_scoreboard_groups_matches_by_viewer_local_day(client: TestClient, monkeypatch):
    """A 20:00 UTC Saturday kickoff is filed under Saturday by ESPN but is Sunday 01:30 in IST."""
    from backend.services import live_scoreboard as ls

    espn_days = {
        "20310104": [
            _fake_espn_event("9001", "2031-01-04T12:30Z", "Chelsea", "Liverpool"),
            _fake_espn_event("9002", "2031-01-04T20:00Z", "Brentford", "Manchester City"),
        ],
        "20310105": [_fake_espn_event("9003", "2031-01-05T14:00Z", "Everton", "Fulham")],
        "20310106": [_fake_espn_event("9004", "2031-01-06T20:00Z", "Arsenal", "Tottenham Hotspur")],
    }
    requested = []

    def fake_day(code, espn_date, ttl):
        requested.append(espn_date)
        return espn_days.get(espn_date, [])

    monkeypatch.setattr(ls, "_fetch_espn_scoreboard_day", fake_day)

    def ids(params):
        res = client.get("/api/v1/live/scoreboard", params={"league": "premier-league", **params})
        assert res.status_code == 200, res.text
        return sorted(m["id"] for m in res.json()["matches"])

    # IST viewer (UTC+5:30): Sunday 5 Jan local runs 4 Jan 18:30Z -> 5 Jan 18:30Z.
    assert ids({"date": "2031-01-05", "tz_offset": 330}) == ["9002", "9003"]
    assert "20310104" in requested and "20310105" in requested
    # Saturday in IST keeps only the 12:30Z match; the 20:00Z one moved to Sunday.
    assert ids({"date": "2031-01-04", "tz_offset": 330}) == ["9001"]
    # UTC viewer and the legacy ESPN-day mode both keep Saturday's two matches together.
    assert ids({"date": "2031-01-04", "tz_offset": 0}) == ["9001", "9002"]
    assert ids({"date": "2031-01-04"}) == ["9001", "9002"]
    # US Pacific viewer (UTC-8): Monday 20:00Z is still Monday local.
    assert ids({"date": "2031-01-06", "tz_offset": -480}) == ["9004"]


def test_live_scoreboard_rejects_bad_date_and_offset(client: TestClient):
    assert client.get("/api/v1/live/scoreboard", params={"date": "05-12-2026"}).status_code == 422
    assert client.get("/api/v1/live/scoreboard", params={"date": "2026-12-05", "tz_offset": 2000}).status_code == 422


def test_alerts_status_and_live_team_schedule(client: TestClient):
    """Verifies /api/v1/alerts/status schema and live team schedule structure."""
    res_status = client.get("/api/v1/alerts/status")
    assert res_status.status_code == 200
    st = res_status.json()
    assert "telegram_configured" in st
    assert "football_data_configured" in st
    assert isinstance(st["active_subscriptions"], int)

    res_team = client.get("/api/v1/global/team/chelsea/stats?venue=all&history=last_10")
    assert res_team.status_code == 200
    tdata = res_team.json()
    assert tdata["team"]["slug"] == "chelsea"
    assert len(tdata["match_history"]) >= 1
    assert "shots" in tdata["match_history"][0]


def test_register_login_me_and_favorites(client: TestClient):
    """Password accounts, signed tokens, and per-user favorites persisted in SQLite."""
    user = register_user(client)

    me = client.get("/api/v1/auth/me", headers=user["headers"])
    assert me.status_code == 200
    assert me.json()["session"]["email"] == user["email"]

    login = client.post("/api/v1/auth/login", json={"email": user["email"], "password": user["password"]})
    assert login.status_code == 200
    assert login.json()["token"]

    fav_item = {
        "id": "player:bukayo-saka",
        "name": "Bukayo Saka",
        "type": "player",
        "subtitle": "Arsenal • FW",
        "href": "/player/bukayo-saka",
    }
    res_fav = client.post("/api/v1/favorites/toggle", json=fav_item, headers=user["headers"])
    assert res_fav.status_code == 200
    assert [f["id"] for f in res_fav.json()["favorites"]] == ["player:bukayo-saka"]

    res_form = client.get("/api/v1/live/club-form?home=Arsenal&away=Chelsea")
    assert res_form.status_code == 200
    form_data = res_form.json()
    assert "source" in form_data
    assert "recommended" in form_data


def test_auth_rejects_bad_credentials_and_tokens(client: TestClient):
    user = register_user(client)
    bad = client.post("/api/v1/auth/login", json={"email": user["email"], "password": "wrong password"})
    assert bad.status_code == 401
    unknown = client.post("/api/v1/auth/login", json={"email": "nobody@example.com", "password": "whatever1"})
    assert unknown.status_code == 401
    assert bad.json()["detail"] == unknown.json()["detail"]

    dup = client.post(
        "/api/v1/auth/register", json={"email": user["email"], "password": "another password"}
    )
    assert dup.status_code == 409

    short = client.post("/api/v1/auth/register", json={"email": "short@example.com", "password": "abc"})
    assert short.status_code == 422

    token = user["headers"]["Authorization"].split(" ", 1)[1]
    body, sig = token.split(".")
    tampered = {"Authorization": f"Bearer {body}.{sig[:-2]}xx"}
    assert client.get("/api/v1/auth/me", headers=tampered).status_code == 401
    assert client.get("/api/v1/auth/me").status_code == 401


def test_old_open_session_endpoints_removed(client: TestClient):
    """The email-only session endpoints let anyone read or overwrite any profile; they must be gone."""
    assert client.get("/api/v1/auth/session?email=someone@example.com").status_code in (404, 405)
    assert client.post(
        "/api/v1/auth/session", json={"email": "someone@example.com", "name": "x", "provider": "credentials"}
    ).status_code in (404, 405)


def test_favorites_isolated_between_users(client: TestClient):
    alice = register_user(client)
    bob = register_user(client)
    item = {"id": "team:chelsea", "name": "Chelsea FC", "type": "team", "subtitle": "PL", "href": "/team/chelsea"}
    client.post("/api/v1/favorites/toggle", json=item, headers=alice["headers"])
    assert client.get("/api/v1/favorites", headers=bob["headers"]).json()["favorites"] == []
    assert client.get("/api/v1/favorites").status_code == 401
    # A body-supplied user_email cannot redirect the write to someone else
    client.post("/api/v1/favorites/toggle", json={**item, "user_email": alice["email"]}, headers=bob["headers"])
    assert [f["id"] for f in client.get("/api/v1/favorites", headers=alice["headers"]).json()["favorites"]] == [
        "team:chelsea"
    ]


def test_login_rate_limited(client: TestClient):
    codes = [
        client.post("/api/v1/auth/login", json={"email": "brute@example.com", "password": "guess1234"}).status_code
        for _ in range(12)
    ]
    assert codes[:10] == [401] * 10
    assert codes[-1] == 429


def test_cors_allows_only_listed_origins(client: TestClient):
    ok = client.options(
        "/api/v1/health",
        headers={"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"},
    )
    assert ok.headers.get("access-control-allow-origin") == "http://localhost:3000"
    evil = client.options(
        "/api/v1/health",
        headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"},
    )
    assert evil.headers.get("access-control-allow-origin") is None
    assert "access-control-allow-credentials" not in ok.headers


def test_password_hashing_roundtrip():
    from backend.services.auth import hash_password, verify_password

    stored = hash_password("s3cret-pass")
    assert stored.startswith("scrypt$")
    assert verify_password("s3cret-pass", stored)
    assert not verify_password("wrong", stored)
    assert hash_password("s3cret-pass") != stored  # salted


def test_outcome_signal_is_honest(client: TestClient):
    """Pre-match leans quote held-out stats and the bookmaker comparison, with a disclaimer and no 'safe' wording."""
    payload = {
        "home_team": "Arsenal",
        "away_team": "Ipswich Town",
        "home_possession": 60.0,
        "home_shots": 17,
        "away_shots": 8,
        "home_form_points": 12.0,
        "away_form_points": 4.0,
        "prediction_mode": "pre_match",
    }
    data = client.post("/api/v1/predict/match-outcome", json=payload).json()
    sig = data["outcome_signal"]
    assert sig is not None
    assert "18+" in sig["disclaimer"] and "not betting advice" in sig["disclaimer"]
    text = (sig["label"] + sig["advisory"]).lower()
    assert "safe" not in text and "recommended" not in text
    assert "betting_signal" not in data

    backtest = client.get("/api/v1/predict/match-backtest").json()
    assert data["model_info"]["model_beats_market"] == backtest["market_comparison"]["model_beats_market"]
    if backtest["market_comparison"]["model_beats_market"] is False:
        assert "not an edge over the market" in sig["advisory"]

    inplay = client.post(
        "/api/v1/predict/match-outcome",
        json={**payload, "prediction_mode": "in_play", "home_goals": 1, "away_goals": 0, "match_minute": 70},
    ).json()
    assert inplay["outcome_signal"] is None


def test_match_backtest_protocol(client: TestClient):
    """Hyperparameters are chosen on a validation season that never overlaps the reported test seasons."""
    bm = client.get("/api/v1/predict/match-backtest").json()
    train, val, test = set(bm["train_seasons"]), set(bm["validation_seasons"]), set(bm["test_seasons"])
    assert train and val and test
    assert not (train & val) and not (train & test) and not (val & test)
    assert max(train) < min(val) < min(test)
    mc = bm["market_comparison"]
    assert mc["matches"] > 0
    assert mc["model_beats_market"] == (mc["model_log_loss"] < mc["market_log_loss"])
    for tier in bm["confidence_tiers"].values():
        assert 0 < tier["matches"] <= bm["test_matches"]


def test_match_predictor_leakage_free_and_inplay_modes(client: TestClient):
    """Ensures pre-match prediction respects club strength & tactics without goal leakage, and in_play handles live scorelines."""
    # 1. Pre-match strong away favorite with 0-0 scoreline must predict Away Win (not 99% Draw!)
    away_fav_res = client.post(
        "/api/v1/predict/match-outcome",
        json={
            "home_team": "Southampton",
            "away_team": "Manchester City",
            "home_possession": 35.0,
            "home_shots": 7,
            "away_shots": 20,
            "home_goals": 0,
            "away_goals": 0,
            "home_form_points": 4.0,
            "away_form_points": 14.0,
            "prediction_mode": "pre_match",
        },
    )
    assert away_fav_res.status_code == 200
    away_data = away_fav_res.json()
    assert away_data["predicted_outcome"] == "Away Win"
    assert abs(sum(away_data["probabilities"].values()) - 100.0) < 0.2
    assert away_data["projected_score"]["away_xg"] > away_data["projected_score"]["home_xg"]

    # 2. Pre-match ignores bogus 2-1 scoreline inputs when prediction_mode == 'pre_match'
    weak_home_res = client.post(
        "/api/v1/predict/match-outcome",
        json={
            "home_team": "Southampton",
            "away_team": "Manchester City",
            "home_possession": 35.0,
            "home_shots": 7,
            "away_shots": 20,
            "home_goals": 2,
            "away_goals": 1,
            "home_form_points": 4.0,
            "away_form_points": 14.0,
            "prediction_mode": "pre_match",
        },
    )
    assert weak_home_res.status_code == 200
    assert weak_home_res.json()["probabilities"] == away_data["probabilities"]

    # 3. In-play mode adjusts live probabilities based on scoreline and match_minute
    inplay_res = client.post(
        "/api/v1/predict/match-outcome",
        json={
            "home_team": "Southampton",
            "away_team": "Manchester City",
            "home_possession": 35.0,
            "home_shots": 7,
            "away_shots": 20,
            "home_goals": 2,
            "away_goals": 0,
            "home_form_points": 4.0,
            "away_form_points": 14.0,
            "prediction_mode": "in_play",
            "match_minute": 82,
        },
    )
    assert inplay_res.status_code == 200
    inplay_data = inplay_res.json()
    assert inplay_data["probabilities"]["Home Win"] > away_data["probabilities"]["Home Win"] + 30.0

    # 4. Automatic Match Preview Intel (prediction + why factors + player duels, no manual sliders)
    prev_res = client.get("/api/v1/live/match-preview?home=Arsenal&away=Chelsea")
    assert prev_res.status_code == 200
    prev_data = prev_res.json()
    assert "prediction" in prev_data
    assert len(prev_data.get("why_factors", [])) >= 3
    assert len(prev_data.get("player_duels", [])) == 3
    assert len(prev_data.get("home_lineup", [])) == 11
    assert len(prev_data.get("away_lineup", [])) == 11
    assert "zone_label" in prev_data["home_lineup"][0]
    assert "heat_weight" in prev_data["home_lineup"][0]
    assert "home_player" in prev_data["player_duels"][0]
    assert "away_player" in prev_data["player_duels"][0]





def test_season_slug_inference_does_not_borrow_major_league_names():
    from backend.services.live_scoreboard import _infer_league_from_season_slug as infer

    assert infer("2026-27-english-premier-league")[0] == "premier-league"
    assert infer("2026-27-german-bundesliga")[0] == "bundesliga"
    assert infer("2026-27-russian-premier-league")[0] == "russian-premier-league"
    assert infer("2026-27-german-2-bundesliga")[0] == "german-2-bundesliga"
    assert infer("2026-27-scottish-championship")[0] == "scottish-championship"


def test_client_ip_trusts_only_configured_proxy_hops(monkeypatch):
    from starlette.requests import Request
    from backend.services.auth import client_ip

    def req(xff=None):
        headers = [(b"x-forwarded-for", xff.encode())] if xff else []
        return Request({"type": "http", "headers": headers, "client": ("10.0.0.5", 1234)})

    monkeypatch.delenv("TRUSTED_PROXY_HOPS", raising=False)
    assert client_ip(req("1.2.3.4")) == "10.0.0.5"  # no proxy configured: header ignored

    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "1")
    assert client_ip(req("203.0.113.9")) == "203.0.113.9"
    # A client-supplied entry on the left cannot override what the trusted proxy appended.
    assert client_ip(req("6.6.6.6, 203.0.113.9")) == "203.0.113.9"
    assert client_ip(req()) == "10.0.0.5"

    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "2")
    assert client_ip(req("6.6.6.6, 203.0.113.9, 172.16.0.1")) == "203.0.113.9"
    assert client_ip(req("203.0.113.9")) == "10.0.0.5"  # fewer entries than hops: fall back


def test_cors_origin_regex_must_be_anchored_https_and_specific(monkeypatch):
    import re
    from backend.main import _cors_origin_regex

    vercel = r"^https://premier-league(-[a-z0-9-]+)?\.vercel\.app$"
    monkeypatch.setenv("CORS_ALLOWED_ORIGIN_REGEX", vercel)
    pattern = _cors_origin_regex()
    assert pattern == vercel
    assert re.fullmatch(pattern, "https://premier-league-git-feature-geeky-ash.vercel.app")
    assert not re.fullmatch(pattern, "https://premier-league.vercel.app.evil.example")

    for bad in (r".*", r"^https://.*$", r"https://premier-league\.vercel\.app", r"^http://x\.vercel\.app$", r"^https://(unclosed$"):
        monkeypatch.setenv("CORS_ALLOWED_ORIGIN_REGEX", bad)
        assert _cors_origin_regex() is None, bad

    monkeypatch.delenv("CORS_ALLOWED_ORIGIN_REGEX")
    assert _cors_origin_regex() is None
