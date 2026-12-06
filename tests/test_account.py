"""Account security (change/reset password, delete account) and goal alerts (offline)."""

import re

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import alerts, goal_alerts, mailer
from tests.conftest import register_user


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def outbox(monkeypatch):
    """Pretends email is configured and records what would be sent."""
    sent = []
    monkeypatch.setattr(mailer, "email_configured", lambda: True)
    monkeypatch.setattr(mailer, "send_email", lambda to, subject, text: sent.append((to, subject, text)) or True)
    return sent


def login(client, email, password):
    return client.post("/api/v1/auth/login", json={"email": email, "password": password})


# ── Change password ──

def test_change_password_ends_other_sessions(client):
    user = register_user(client)
    other_device = login(client, user["email"], user["password"]).json()["token"]

    bad = client.post("/api/v1/auth/change-password", headers=user["headers"],
                      json={"current_password": "wrong password", "new_password": "a brand new secret"})
    assert bad.status_code == 403
    same = client.post("/api/v1/auth/change-password", headers=user["headers"],
                       json={"current_password": user["password"], "new_password": user["password"]})
    assert same.status_code == 422

    res = client.post("/api/v1/auth/change-password", headers=user["headers"],
                      json={"current_password": user["password"], "new_password": "a brand new secret"})
    assert res.status_code == 200, res.text
    fresh = {"Authorization": f"Bearer {res.json()['token']}"}
    assert client.get("/api/v1/auth/me", headers=fresh).status_code == 200
    for old in (user["headers"], {"Authorization": f"Bearer {other_device}"}):
        expired = client.get("/api/v1/auth/me", headers=old)
        assert expired.status_code == 401 and "session has ended" in expired.json()["detail"]
    assert login(client, user["email"], user["password"]).status_code == 401
    assert login(client, user["email"], "a brand new secret").status_code == 200


def test_change_password_needs_sign_in_and_a_long_password(client):
    assert client.post("/api/v1/auth/change-password",
                       json={"current_password": "x", "new_password": "long enough pw"}).status_code == 401
    user = register_user(client)
    short = client.post("/api/v1/auth/change-password", headers=user["headers"],
                        json={"current_password": user["password"], "new_password": "short"})
    assert short.status_code == 422


# ── Forgot / reset password ──

def test_forgot_password_without_email_service_says_so(client, monkeypatch):
    monkeypatch.setattr(mailer, "email_configured", lambda: False)
    res = client.post("/api/v1/auth/forgot-password", json={"email": "someone@example.com"})
    assert res.status_code == 503 and "isn't set up" in res.json()["detail"]


def test_password_reset_flow(client, outbox):
    user = register_user(client)
    res = client.post("/api/v1/auth/forgot-password", json={"email": user["email"].upper()},
                      headers={"Origin": "http://localhost:3000"})
    assert res.status_code == 202
    assert len(outbox) == 1 and outbox[0][0] == user["email"]
    link = re.search(r"http://localhost:3000/reset-password\?token=(\S+)", outbox[0][2])
    assert link, outbox[0][2]
    token = link.group(1)

    reset = client.post("/api/v1/auth/reset-password", json={"token": token, "new_password": "reset to this one"})
    assert reset.status_code == 200, reset.text
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {reset.json()['token']}"}).status_code == 200
    assert client.get("/api/v1/auth/me", headers=user["headers"]).status_code == 401  # old session ended
    assert login(client, user["email"], "reset to this one").status_code == 200
    # A link works once.
    again = client.post("/api/v1/auth/reset-password", json={"token": token, "new_password": "and again please"})
    assert again.status_code == 400


def test_forgot_password_does_not_reveal_accounts(client, outbox):
    known = register_user(client)
    a = client.post("/api/v1/auth/forgot-password", json={"email": known["email"]})
    b = client.post("/api/v1/auth/forgot-password", json={"email": "nobody-here@example.com"})
    assert a.status_code == b.status_code == 202 and a.json() == b.json()
    assert [to for to, _, _ in outbox] == [known["email"]]


def test_reset_link_expires(client, outbox, monkeypatch):
    from backend import main
    user = register_user(client)
    monkeypatch.setattr(main, "PASSWORD_RESET_TTL_SECONDS", -1)
    client.post("/api/v1/auth/forgot-password", json={"email": user["email"]})
    token = re.search(r"token=(\S+)", outbox[-1][2]).group(1)
    res = client.post("/api/v1/auth/reset-password", json={"token": token, "new_password": "too late for this"})
    assert res.status_code == 400
    bogus = client.post("/api/v1/auth/reset-password", json={"token": "x" * 43, "new_password": "made up token!"})
    assert bogus.status_code == 400


def test_reset_emails_are_capped_per_address(client, outbox):
    user = register_user(client)
    for _ in range(5):
        assert client.post("/api/v1/auth/forgot-password", json={"email": user["email"]}).status_code == 202
    assert len(outbox) == 3


# ── Delete account ──

def test_delete_account_removes_everything(client):
    from backend.services.database import db_get_profile, db_list_favorites
    user = register_user(client)
    client.put("/api/v1/profile", headers=user["headers"], json={
        "name": "Del Me", "bio": "", "location": "", "favorite_team": "Arsenal", "favorite_players": [],
    })
    client.post("/api/v1/favorites/toggle", headers=user["headers"],
                json={"id": "arsenal", "name": "Arsenal", "type": "team", "subtitle": "", "href": "/team/arsenal"})
    assert db_list_favorites(user["email"])

    wrong = client.post("/api/v1/auth/delete-account", headers=user["headers"], json={"password": "not it"})
    assert wrong.status_code == 403
    res = client.post("/api/v1/auth/delete-account", headers=user["headers"], json={"password": user["password"]})
    assert res.status_code == 204
    assert db_get_profile(user["email"]) is None and db_list_favorites(user["email"]) == []
    assert client.get("/api/v1/auth/me", headers=user["headers"]).status_code == 401
    assert login(client, user["email"], user["password"]).status_code == 401
    # The email can sign up again, and the deleted account's token doesn't work for the new one.
    again = register_user(client, email=user["email"])
    assert client.get("/api/v1/auth/me", headers=again["headers"]).status_code == 200
    assert client.get("/api/v1/profile", headers=user["headers"]).status_code == 401


# ── Goal alerts ──

def scoreboard_event(eid="401", state="in"):
    return {
        "id": eid,
        "league": {"name": "LALIGA"},
        "competitions": [{
            "status": {"type": {"state": state}},
            "competitors": [
                {"homeAway": "home", "team": {"id": "83", "displayName": "Barcelona"}, "score": "2"},
                {"homeAway": "away", "team": {"id": "86", "displayName": "Real Madrid"}, "score": "1"},
            ],
            "details": [
                {"scoringPlay": True, "team": {"id": "83"}, "clock": {"displayValue": "12'"},
                 "athletesInvolved": [{"id": "231050", "displayName": "Raphinha"}]},
                {"yellowCard": True, "team": {"id": "86"}, "clock": {"displayValue": "30'"}, "athletesInvolved": [{"id": "9"}]},
                {"scoringPlay": True, "team": {"id": "86"}, "clock": {"displayValue": "40'"},
                 "athletesInvolved": [{"id": "5", "displayName": "Kylian Mbappé"}]},
                {"scoringPlay": True, "ownGoal": True, "team": {"id": "83"}, "clock": {"displayValue": "55'"},
                 "athletesInvolved": [{"id": "7", "displayName": "Antonio Rüdiger"}]},
            ],
        }],
    }


def test_live_goals_keep_the_running_score():
    goals = goal_alerts.live_goals([scoreboard_event(), scoreboard_event("402", state="post")])
    assert [(g["scorer_name"], g["home_score"], g["away_score"]) for g in goals] == [
        ("Raphinha", 1, 0), ("Kylian Mbappé", 1, 1), ("Antonio Rüdiger", 2, 1),
    ]
    assert goals[2]["own_goal"] and goals[2]["team_name"] == "Barcelona"


def test_alerts_match_team_and_players_but_not_own_goals_for_players():
    goals = goal_alerts.live_goals([scoreboard_event()])
    team_fan = {"team": "FC Barcelona", "team_slug": "barcelona", "players": []}
    player_fan = {"team": "", "players": [{"id": "espn-231050-raphinha", "name": "Raphinha"}, {"id": "x", "name": "Antonio Rüdiger"}]}
    team_alerts = [goal_alerts.alerts_for(team_fan, g) for g in goals]
    assert [a and a["title"] for a in team_alerts] == ["Goal for Barcelona", None, "Goal for Barcelona"]
    assert "Barcelona 2–1 Real Madrid" in team_alerts[2]["body"] and "own goal" in team_alerts[2]["body"]
    player_alerts = [goal_alerts.alerts_for(player_fan, g) for g in goals]
    assert player_alerts[0]["title"] == "Raphinha scored for Barcelona"
    assert player_alerts[0]["href"] == "/player/espn-231050-raphinha"
    assert player_alerts[1] is None and player_alerts[2] is None  # an own goal isn't "scoring"


def test_poll_stores_each_goal_once_and_shows_it(client, monkeypatch):
    user = register_user(client)
    client.put("/api/v1/profile", headers=user["headers"], json={
        "name": "Fan", "bio": "", "location": "", "favorite_team": "Barcelona",
        "favorite_team_slug": "barcelona", "favorite_players": [],
    })
    monkeypatch.setattr(goal_alerts, "_fetch_espn_scoreboard_day", lambda code, day, ttl: [scoreboard_event()])
    goal_alerts.invalidate_subscribers()
    assert goal_alerts.poll_once() == 2
    assert goal_alerts.poll_once() == 0

    res = client.get("/api/v1/notifications", headers=user["headers"]).json()
    assert res["unread"] == 2 and res["notifications"][0]["title"] == "Goal for Barcelona"
    client.post("/api/v1/notifications/read", headers=user["headers"])
    assert client.get("/api/v1/notifications", headers=user["headers"]).json()["unread"] == 0

    # Turning alerts off stops them.
    off = client.put("/api/v1/profile/goal-alerts", headers=user["headers"], json={"mode": "off"})
    assert off.status_code == 200 and off.json()["profile"]["goalAlerts"] == "off"
    assert all(s["email"] != user["email"] for s in goal_alerts.subscribers())
    goal_alerts.invalidate_subscribers()


def test_email_goal_alerts_need_an_email_service(client, monkeypatch):
    user = register_user(client)
    monkeypatch.setattr(mailer, "email_configured", lambda: False)
    res = client.put("/api/v1/profile/goal-alerts", headers=user["headers"], json={"mode": "email"})
    assert res.status_code == 503
    assert client.put("/api/v1/profile/goal-alerts", headers=user["headers"], json={"mode": "loud"}).status_code == 422


def test_poll_skips_espn_when_nobody_has_alerts(monkeypatch):
    monkeypatch.setattr(goal_alerts, "subscribers", lambda: [])
    monkeypatch.setattr(goal_alerts, "_fetch_espn_scoreboard_day", lambda *a: pytest.fail("ESPN was called"))
    assert goal_alerts.poll_once() == 0


def test_foul_poller_reads_subscriptions_from_memory(monkeypatch):
    calls = []
    monkeypatch.setattr(alerts, "get_all_subscriptions", lambda owner_email=None: calls.append(1) or [])
    alerts.invalidate_poller_subscriptions()
    alerts.subscriptions_for_poller()
    alerts.subscriptions_for_poller()
    assert len(calls) == 1  # the second minute's pass used the in-memory copy
    alerts.invalidate_poller_subscriptions()
    alerts.subscriptions_for_poller()
    assert len(calls) == 2
    alerts.invalidate_poller_subscriptions()
