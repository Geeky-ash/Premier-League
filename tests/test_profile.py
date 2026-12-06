"""Profile page API: details, favourite team/players, photo upload and personalised news (offline)."""

import base64

import pytest
from fastapi.testclient import TestClient

from backend.main import app
from backend.services import profile_news
from tests.conftest import register_user

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


def data_url(mime: str, raw: bytes) -> str:
    return f"data:{mime};base64,{base64.b64encode(raw).decode()}"


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture
def user(client):
    return register_user(client)


def test_profile_requires_sign_in(client):
    assert client.get("/api/v1/profile").status_code == 401
    assert client.put("/api/v1/profile", json={"name": "x"}).status_code == 401
    assert client.get("/api/v1/profile/news").status_code == 401
    assert client.delete("/api/v1/profile/avatar").status_code == 401


def test_new_account_has_an_empty_profile(client, user):
    res = client.get("/api/v1/profile", headers=user["headers"])
    assert res.status_code == 200
    profile = res.json()["profile"]
    assert profile["email"] == user["email"] and profile["name"] == "QA Analyst"
    assert profile["createdAt"]
    assert profile["bio"] == "" and profile["favoriteTeam"] == ""
    assert profile["favoritePlayers"] == [] and profile["avatar"] is None
    assert res.json()["favorites"] == []


def test_update_profile_saves_details_and_dedupes_players(client, user):
    body = {
        "name": "  Gooner Fan ",
        "bio": "North London is red",
        "location": "London",
        "favorite_team": "Arsenal",
        "favorite_players": [
            {"id": "bukayo-saka", "name": "Bukayo Saka", "club": "Arsenal"},
            {"id": "Bukayo-Saka", "name": "Bukayo Saka", "club": "Arsenal"},
            {"id": "declan-rice", "name": "Declan Rice", "club": "Arsenal"},
        ],
    }
    res = client.put("/api/v1/profile", headers=user["headers"], json=body)
    assert res.status_code == 200, res.text
    profile = res.json()["profile"]
    assert profile["name"] == "Gooner Fan"
    assert profile["location"] == "London" and profile["favoriteTeam"] == "Arsenal"
    assert [p["id"] for p in profile["favoritePlayers"]] == ["bukayo-saka", "declan-rice"]

    # Persisted: a fresh read and /auth/me both see the new name
    again = client.get("/api/v1/profile", headers=user["headers"]).json()["profile"]
    assert again["bio"] == "North London is red"
    assert client.get("/api/v1/auth/me", headers=user["headers"]).json()["session"]["name"] == "Gooner Fan"


def test_profile_saves_worldwide_team_and_players(client, user):
    body = {
        "name": "Fan",
        "favorite_team": "Boca Juniors",
        "favorite_team_slug": "boca-juniors",
        "favorite_team_crest": "https://a.espncdn.com/i/teamlogos/soccer/500/5.png",
        "favorite_players": [
            {"id": "espn-231050-raphinha", "name": "Raphinha", "club": "Barcelona",
             "photo": "https://a.espncdn.com/i/headshots/soccer/players/full/231050.png"},
            {"id": "espn-1234567890-a-very-long-worldwide-player-name-from-the-search-index", "name": "Long Name"},
        ],
    }
    res = client.put("/api/v1/profile", headers=user["headers"], json=body)
    assert res.status_code == 200, res.text
    profile = client.get("/api/v1/profile", headers=user["headers"]).json()["profile"]
    assert profile["favoriteTeam"] == "Boca Juniors" and profile["favoriteTeamSlug"] == "boca-juniors"
    assert profile["favoriteTeamCrest"].endswith("/5.png")
    assert profile["favoritePlayers"][0]["photo"].endswith("/231050.png")
    assert "photo" not in profile["favoritePlayers"][1]

    # Clearing the team also clears its crest and link
    client.put("/api/v1/profile", headers=user["headers"], json={**body, "favorite_team": ""})
    profile = client.get("/api/v1/profile", headers=user["headers"]).json()["profile"]
    assert profile["favoriteTeam"] == "" and profile["favoriteTeamSlug"] == "" and profile["favoriteTeamCrest"] == ""


@pytest.mark.parametrize(
    "body",
    [
        {"name": "ok", "favorite_team": "X", "favorite_team_crest": "javascript:alert(1)"},
        {"name": "ok", "favorite_team": "X", "favorite_team_crest": "http://insecure.example/x.png"},
        {"name": "ok", "favorite_team": "X", "favorite_team_slug": "Bad Slug/../"},
        {"name": "ok", "favorite_players": [{"id": "p", "name": "P", "photo": "data:image/png;base64,AAAA"}]},
    ],
    ids=["script-crest", "http-crest", "bad-slug", "data-photo"],
)
def test_profile_rejects_unsafe_team_and_player_links(client, user, body):
    assert client.put("/api/v1/profile", headers=user["headers"], json=body).status_code == 422


@pytest.mark.parametrize(
    "body",
    [
        {"name": "   "},
        {"name": "ok", "bio": "x" * 281},
        {"name": "ok", "location": "x" * 81},
        {"name": "ok", "favorite_players": [{"id": f"p{i}", "name": f"P {i}"} for i in range(11)]},
        {"name": "ok", "favorite_players": [{"id": "", "name": "No id"}]},
    ],
    ids=["blank-name", "long-bio", "long-location", "too-many-players", "empty-player-id"],
)
def test_update_profile_rejects_invalid_input(client, user, body):
    assert client.put("/api/v1/profile", headers=user["headers"], json=body).status_code == 422


def test_avatar_upload_and_remove(client, user):
    res = client.put("/api/v1/profile/avatar", headers=user["headers"], json={"image": data_url("image/png", PNG)})
    assert res.status_code == 200, res.text
    assert res.json()["profile"]["avatar"] == data_url("image/png", PNG)

    # Replacing works, and saving details keeps the photo
    client.put("/api/v1/profile/avatar", headers=user["headers"], json={"image": data_url("image/jpeg", JPEG)})
    client.put("/api/v1/profile", headers=user["headers"], json={"name": "Fan"})
    assert client.get("/api/v1/profile", headers=user["headers"]).json()["profile"]["avatar"].startswith("data:image/jpeg")

    res = client.delete("/api/v1/profile/avatar", headers=user["headers"])
    assert res.status_code == 200 and res.json()["profile"]["avatar"] is None


@pytest.mark.parametrize(
    "image,status",
    [
        (data_url("image/jpeg", PNG), 422),  # bytes are a PNG, label says JPEG
        ("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=", 422),  # SVG can carry scripts
        ("data:image/png;base64,not*base64", 422),
        ("https://example.com/me.png", 422),
        (data_url("image/png", b"\x89PNG\r\n\x1a\n" + b"\x00" * (200 * 1024)), 413),
    ],
    ids=["type-mismatch", "svg", "bad-base64", "remote-url", "too-large"],
)
def test_avatar_rejects_bad_images(client, user, image, status):
    res = client.put("/api/v1/profile/avatar", headers=user["headers"], json={"image": image})
    assert res.status_code == status, res.text
    assert client.get("/api/v1/profile", headers=user["headers"]).json()["profile"]["avatar"] is None


def test_profile_news_uses_favourites(client, user, monkeypatch):
    calls = []

    async def fake_fetch(_client, subject, kind, limit):
        calls.append((subject, kind, limit))
        return [{"headline": f"{subject} story", "link": "https://example.com/a", "source": "Test",
                 "pub_date": "", "timestamp": "1h ago"}]

    profile_news.clear_cache()
    monkeypatch.setattr(profile_news, "_fetch_subject", fake_fetch)

    empty = client.get("/api/v1/profile/news", headers=user["headers"]).json()
    assert empty == {"team": None, "players": []} and calls == []

    client.put("/api/v1/profile", headers=user["headers"], json={
        "name": "Fan", "favorite_team": "Arsenal",
        "favorite_players": [{"id": "bukayo-saka", "name": "Bukayo Saka", "club": "Arsenal"}],
    })
    news = client.get("/api/v1/profile/news", headers=user["headers"]).json()
    assert news["team"]["name"] == "Arsenal" and news["team"]["items"][0]["headline"] == "Arsenal story"
    assert [g["name"] for g in news["players"]] == ["Bukayo Saka"]
    assert ("Arsenal", "team", 8) in calls and ("Bukayo Saka", "player", 4) in calls

    # Cached: a second request does not search again
    client.get("/api/v1/profile/news", headers=user["headers"])
    assert len(calls) == 2


def test_profile_news_falls_back_to_general_feed(client, user, monkeypatch):
    async def failing_fetch(*_args):
        return None

    async def general_feed():
        return [
            {"headline": "Saka scores twice", "summary": "", "club": "Arsenal", "link": "https://x/1",
             "source": "BBC", "pub_date": "", "timestamp": "2h ago"},
            {"headline": "Chelsea win", "summary": "", "club": "Chelsea", "link": "https://x/2",
             "source": "BBC", "pub_date": "", "timestamp": "3h ago"},
        ]

    profile_news.clear_cache()
    monkeypatch.setattr(profile_news, "_fetch_subject", failing_fetch)
    monkeypatch.setattr(profile_news, "get_live_football_news", general_feed)
    client.put("/api/v1/profile", headers=user["headers"], json={"name": "Fan", "favorite_team": "Arsenal"})
    team = client.get("/api/v1/profile/news", headers=user["headers"]).json()["team"]
    assert team["source"] == "fallback"
    assert [i["headline"] for i in team["items"]] == ["Saka scores twice"]


def test_google_news_parsing_and_ranking():
    xml = b"""<?xml version="1.0"?><rss><channel>
      <item><title>Transfer round-up - The Paper</title><link>https://n/1</link>
        <pubDate>Sun, 06 Dec 2026 07:00:00 GMT</pubDate><source url="https://p">The Paper</source></item>
      <item><title>Spurs edge derby - Daily</title><link>https://n/2</link>
        <pubDate>Sun, 06 Dec 2026 06:00:00 GMT</pubDate><source url="https://d">Daily</source></item>
      <item><title>Spurs edge derby - Daily</title><link>https://n/3</link>
        <pubDate>Sun, 06 Dec 2026 05:00:00 GMT</pubDate><source url="https://d">Daily</source></item>
      <item><title>bad</title><link>javascript:alert(1)</link></item>
    </channel></rss>"""
    items = profile_news.parse_google_news(xml, limit=10)
    assert [i["headline"] for i in items] == ["Transfer round-up", "Spurs edge derby"]
    assert items[0]["source"] == "The Paper"

    keywords = profile_news.headline_keywords("Tottenham Hotspur", "team")
    ranked = profile_news.rank_by_headline(items, keywords, limit=2)
    assert ranked[0]["headline"] == "Spurs edge derby"
    assert profile_news.headline_keywords("Bukayo Saka", "player") == ["Bukayo Saka", "Saka"]
    assert profile_news.headline_keywords("Manchester United", "team") == ["Manchester United", "Man Utd", "Man United"]


def test_server_error_is_json_and_keeps_cors_headers(client, user, monkeypatch):
    """A crash must still reach the browser as a readable error, not a bare "Failed to fetch"."""
    from backend.services import database

    def boom(*_args, **_kwargs):
        raise RuntimeError("database went away")

    monkeypatch.setattr(database, "db_update_profile", boom)
    res = client.put(
        "/api/v1/profile",
        headers={**user["headers"], "Origin": "http://localhost:3000"},
        json={"name": "Fan"},
    )
    assert res.status_code == 500
    assert res.json()["detail"].startswith("The server hit an unexpected error")
    assert res.headers.get("access-control-allow-origin") == "http://localhost:3000"
