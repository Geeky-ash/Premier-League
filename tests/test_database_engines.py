"""The persistence layer behaves the same on SQLite and on PostgreSQL.

SQLite always runs. PostgreSQL runs when TEST_DATABASE_URL points at a server (CI starts one); the
test works inside a throwaway schema, so it never touches existing tables.
"""

import os
import uuid
from urllib.parse import quote

import pytest

from backend.services import database as db

PG_URL = os.getenv("TEST_DATABASE_URL", "").strip()


@pytest.fixture(params=["sqlite", "postgres"])
def engine(request, tmp_path, monkeypatch):
    # Reset the module's cached connection and init marker so each engine starts clean.
    monkeypatch.setattr(db, "_pg_conn", None)
    monkeypatch.setattr(db, "_initialized_for", None)
    if request.param == "sqlite":
        monkeypatch.delenv("DATABASE_URL", raising=False)
        monkeypatch.setenv("APP_DB_PATH", str(tmp_path / "state.db"))
        yield "sqlite"
        return

    if not PG_URL:
        pytest.skip("TEST_DATABASE_URL not set")
    psycopg = pytest.importorskip("psycopg")
    schema = f"test_{uuid.uuid4().hex[:12]}"
    with psycopg.connect(PG_URL, autocommit=True) as admin:
        admin.execute(f"CREATE SCHEMA {schema}")
    sep = "&" if "?" in PG_URL else "?"
    monkeypatch.setenv("DATABASE_URL", f"{PG_URL}{sep}options={quote(f'-csearch_path={schema}')}")
    try:
        yield "postgres"
    finally:
        if db._pg_conn is not None:
            db._pg_conn.close()
        with psycopg.connect(PG_URL, autocommit=True) as admin:
            admin.execute(f"DROP SCHEMA {schema} CASCADE")


def test_accounts_favorites_alerts_round_trip(engine):
    assert db.using_postgres() is (engine == "postgres")
    db.init_db()
    db.init_db()  # idempotent

    # Accounts: create, reject duplicates, read back, touch login
    user = db.db_create_user("Ana@Example.com ", "Ana", "hash-1")
    assert user["email"] == "ana@example.com" and user["name"] == "Ana"
    with pytest.raises(db.UserExistsError):
        db.db_create_user("ana@example.com", "Someone else", "hash-2")
    stored = db.db_get_user_with_hash("ANA@example.com")
    assert stored["password_hash"] == "hash-1"
    db.db_touch_login("ana@example.com")
    assert db.db_get_user("ana@example.com")["signedInAt"] >= user["signedInAt"]
    assert db.db_get_user("nobody@example.com") is None

    # Favorites: toggle on, list, toggle off
    item = {"id": "player-1", "name": "Saka", "type": "player", "subtitle": "Arsenal", "href": "/player/1"}
    favs = db.db_toggle_favorite("ana@example.com", item)
    assert [f["id"] for f in favs] == ["player-1"]
    assert db.db_toggle_favorite("ana@example.com", item) == []

    # Alert subscriptions: insert, then upsert the same id
    sub = {
        "subscription_id": "sub-1",
        "chat_id": "12345",
        "foul_threshold": 2,
        "created_at": "2026-12-06T00:00:00+00:00",
        "owner_email": "ana@example.com",
    }
    db.db_save_subscription(sub)
    db.db_save_subscription({**sub, "foul_threshold": 3})
    subs = db.db_list_subscriptions()
    assert len(subs) == 1 and subs[0]["foul_threshold"] == 3 and subs[0]["active"] is True
    assert subs[0]["owner_email"] == "ana@example.com"

    # Dispatch log: newest first, filtered by chat id
    for i in range(3):
        db.db_log_dispatch({"alert_id": f"a{i}", "chat_id": "12345" if i < 2 else "999", "message": f"m{i}",
                            "provider_response": {"ok": True}})
    assert [r["alert_id"] for r in db.db_list_dispatches(limit=10)] == ["a2", "a1", "a0"]
    assert [r["alert_id"] for r in db.db_list_dispatches(limit=10, chat_ids=["12345"])] == ["a1", "a0"]
    assert db.db_list_dispatches(chat_ids=[]) == []

    # Dedup keys: first mark wins, repeats are ignored
    assert db.db_mark_foul_dedup("match-1:player-9:2") is True
    assert db.db_mark_foul_dedup("match-1:player-9:2") is False


def test_legacy_passwordless_row_can_be_claimed_once(engine):
    db.init_db()
    with db._connect() as conn:
        conn.execute(
            "INSERT INTO analyst_users (email, name, provider, signed_in_at) VALUES (?, ?, 'guest', ?)",
            ("old@example.com", "Old", "2025-01-01T00:00:00+00:00"),
        )
    claimed = db.db_create_user("old@example.com", "Claimed", "hash")
    assert claimed["name"] == "Claimed"
    with pytest.raises(db.UserExistsError):
        db.db_create_user("old@example.com", "Again", "hash-2")


def test_postgres_reconnects_after_server_drops_the_connection(engine):
    """Neon closes idle connections when it suspends; the next query must reconnect by itself."""
    if engine != "postgres":
        pytest.skip("PostgreSQL only")
    import psycopg

    db.db_create_user("idle@example.com", "Idle", "hash")
    pid = db._pg_conn.info.backend_pid
    with psycopg.connect(PG_URL, autocommit=True) as admin:
        admin.execute("SELECT pg_terminate_backend(%s)", (pid,))
    assert db.db_get_user("idle@example.com")["name"] == "Idle"
    assert db._pg_conn.info.backend_pid != pid


def test_profile_round_trip(engine):
    db.init_db()
    db.db_create_user("fan@example.com", "Fan", "hash")
    empty = db.db_get_profile("FAN@example.com")
    assert empty["favoriteTeam"] == "" and empty["favoritePlayers"] == [] and empty["avatar"] is None
    assert empty["favoriteTeamSlug"] == "" and empty["favoriteTeamCrest"] == ""

    players = [{"id": "bukayo-saka", "name": "Bukayo Saka", "club": "Arsenal"}]
    saved = db.db_update_profile("fan@example.com", "Gooner", "bio", "London", "Arsenal", players)
    assert saved["name"] == "Gooner" and saved["favoritePlayers"] == players

    world = db.db_update_profile("fan@example.com", "Gooner", "bio", "London", "Flamengo", players,
                                 favorite_team_slug="flamengo", favorite_team_crest="https://x/flamengo.png")
    assert world["favoriteTeamSlug"] == "flamengo" and world["favoriteTeamCrest"] == "https://x/flamengo.png"

    assert db.db_set_avatar("fan@example.com", "data:image/png;base64,AAAA") is True
    db.db_update_profile("fan@example.com", "Gooner", "new bio", "London", "Arsenal", players)
    got = db.db_get_profile("fan@example.com")
    assert got["avatar"] == "data:image/png;base64,AAAA" and got["bio"] == "new bio"
    assert db.db_set_avatar("fan@example.com", None) is True
    assert db.db_get_profile("fan@example.com")["avatar"] is None

    assert db.db_get_profile("nobody@example.com") is None
    assert db.db_update_profile("nobody@example.com", "x", "", "", "", []) is None
    assert db.db_set_avatar("nobody@example.com", None) is False
