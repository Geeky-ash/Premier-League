"""Persistence engine for PlayerStats Enterprise (backend/services/database.py).

Stores application state that must survive restarts:
- In-play foul alert subscriptions and the dispatch log
- Background poller deduplication keys (prevents duplicate Telegram alerts)
- Analyst accounts and starred favorites
- Profile details: bio, location, favourite team and players, profile photo

Two storage engines, one set of queries:
- PostgreSQL when DATABASE_URL is set (e.g. a free Neon database), for hosts whose disk is wiped on
  restart such as Render's free plan.
- SQLite otherwise, at APP_DB_PATH or data/app_state.db (local development and tests).

Queries are written in the SQL both engines accept (INSERT ... ON CONFLICT, `?` placeholders that are
rewritten to `%s` for Postgres), so every function behaves the same on either engine.
"""

from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import sqlite3
import threading
from typing import Any, Dict, List, Optional, Sequence

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_DB_PATH = PROJECT_ROOT / "data" / "app_state.db"
_DB_LOCK = threading.RLock()

# Tables, with the one column type that differs between the engines left as {autoid}.
_SCHEMA = [
    """
    CREATE TABLE IF NOT EXISTS foul_subscriptions (
        subscription_id TEXT PRIMARY KEY,
        chat_id TEXT NOT NULL,
        email TEXT,
        foul_threshold INTEGER NOT NULL DEFAULT 2,
        player_name TEXT NOT NULL DEFAULT 'ANY_PLAYER',
        match_id TEXT NOT NULL DEFAULT 'ALL_MATCHES',
        created_at TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS alert_dispatch_log (
        id {autoid},
        alert_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        status TEXT NOT NULL,
        chat_id TEXT,
        recipient TEXT,
        message TEXT NOT NULL,
        provider_response TEXT,
        timestamp TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS foul_dedup (
        dedup_key TEXT PRIMARY KEY,
        created_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS analyst_users (
        email TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT 'credentials',
        signed_in_at TEXT NOT NULL
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS favorites (
        user_email TEXT NOT NULL,
        item_id TEXT NOT NULL,
        name TEXT NOT NULL,
        type TEXT NOT NULL,
        subtitle TEXT NOT NULL,
        href TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (user_email, item_id)
    )
    """,
    # One row per account, created on first save. The photo is a small data: URL (the browser
    # shrinks it to 256x256 first), kept here because free hosts such as Render have no lasting disk.
    """
    CREATE TABLE IF NOT EXISTS user_profiles (
        email TEXT PRIMARY KEY,
        bio TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        favorite_team TEXT NOT NULL DEFAULT '',
        favorite_players TEXT NOT NULL DEFAULT '[]',
        avatar TEXT,
        updated_at TEXT NOT NULL
    )
    """,
]

# Columns added after the first schema version: (table, column, type).
_ADDED_COLUMNS = [
    ("analyst_users", "password_hash", "TEXT"),
    ("analyst_users", "created_at", "TEXT"),
    ("foul_subscriptions", "owner_email", "TEXT"),
    # Favourite team from the worldwide search: its team-page slug and crest image URL.
    ("user_profiles", "favorite_team_slug", "TEXT"),
    ("user_profiles", "favorite_team_crest", "TEXT"),
]


# --------------------------------------------------------------------------------------------
# Connections
# --------------------------------------------------------------------------------------------


def _database_url() -> str:
    return os.getenv("DATABASE_URL", "").strip()


def _db_path() -> Path:
    custom = os.getenv("APP_DB_PATH")
    return Path(custom) if custom else DEFAULT_DB_PATH


def using_postgres() -> bool:
    return _database_url().startswith(("postgres://", "postgresql://"))


def account_storage_engine() -> str:
    """Which engine stores accounts and alert rules; reported by /api/v1/health (never the URL)."""
    return "postgresql" if using_postgres() else "sqlite"


class _Conn:
    """Minimal common interface over sqlite3 and psycopg connections (rows are dict-like)."""

    def __init__(self, raw: Any, postgres: bool) -> None:
        self.raw = raw
        self.postgres = postgres

    def execute(self, sql: str, params: Sequence[Any] = ()) -> Any:
        if self.postgres:
            sql = sql.replace("?", "%s")
        return self.raw.execute(sql, tuple(params))


_pg_conn: Any = None
_initialized_for: Optional[str] = None


def _open_postgres() -> Any:
    import psycopg
    from psycopg.rows import dict_row

    from psycopg.conninfo import conninfo_to_dict

    # Remote servers (Neon, other hosted Postgres) get TLS unless the URL chooses an sslmode itself;
    # a local server, e.g. in CI or development, is used as configured.
    url = _database_url()
    kwargs: Dict[str, Any] = {"row_factory": dict_row, "connect_timeout": 15}
    info = conninfo_to_dict(url)
    host = str(info.get("host") or "")
    is_local = host in ("", "localhost", "127.0.0.1", "::1") or host.startswith("/")
    if "sslmode" not in info and not is_local:
        kwargs["sslmode"] = "require"
    # Connection poolers (Neon's "-pooler" hosts run PgBouncer) may hand each transaction a different
    # server connection, so server-side prepared statements are switched off for them.
    if "-pooler" in host:
        kwargs["prepare_threshold"] = None
    return psycopg.connect(url, **kwargs)


class _Transaction:
    """`with _connect() as conn:` commits on success and rolls back on error, on either engine.

    The Postgres connection is reused across calls (opening a TLS connection per query would add
    hundreds of milliseconds) and reopened if the server closed it, e.g. after Neon auto-suspends.
    """

    def __enter__(self) -> _Conn:
        global _pg_conn
        _DB_LOCK.acquire()
        try:
            if using_postgres():
                if _pg_conn is None or _pg_conn.closed or _pg_conn.broken:
                    _pg_conn = _open_postgres()
                else:
                    try:
                        _pg_conn.execute("SELECT 1")
                    except Exception:
                        try:
                            _pg_conn.close()
                        except Exception:
                            pass
                        _pg_conn = _open_postgres()
                self._conn = _Conn(_pg_conn, postgres=True)
            else:
                path = _db_path()
                path.parent.mkdir(parents=True, exist_ok=True)
                raw = sqlite3.connect(str(path), check_same_thread=False)
                raw.row_factory = sqlite3.Row
                self._conn = _Conn(raw, postgres=False)
            return self._conn
        except Exception:
            _DB_LOCK.release()
            raise

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        try:
            if exc_type is None:
                self._conn.raw.commit()
            else:
                self._conn.raw.rollback()
        finally:
            if not self._conn.postgres:
                self._conn.raw.close()
            _DB_LOCK.release()


def _connect() -> _Transaction:
    return _Transaction()


# --------------------------------------------------------------------------------------------
# Schema
# --------------------------------------------------------------------------------------------


def _columns(conn: _Conn, table: str) -> List[str]:
    if conn.postgres:
        rows = conn.execute(
            "SELECT column_name AS name FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = ?",
            (table,),
        ).fetchall()
    else:
        rows = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return [r["name"] for r in rows]


def _migrate(conn: _Conn) -> None:
    """Adds columns introduced after the first schema version (idempotent)."""
    for table, column, col_type in _ADDED_COLUMNS:
        if column not in _columns(conn, table):
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {col_type}")


def init_db() -> None:
    """Creates the tables once per database target (idempotent)."""
    global _initialized_for
    target = _database_url() if using_postgres() else str(_db_path())
    if _initialized_for == target and (using_postgres() or _db_path().exists()):
        return
    with _connect() as conn:
        autoid = "BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY" if conn.postgres else "INTEGER PRIMARY KEY AUTOINCREMENT"
        for statement in _SCHEMA:
            conn.execute(statement.format(autoid=autoid))
        _migrate(conn)
    _initialized_for = target
    logger.info("App state database ready (%s)", "PostgreSQL" if using_postgres() else f"SQLite at {target}")


# --------------------------------------------------------------------------------------------
# Alert subscriptions, dispatch log, dedup
# --------------------------------------------------------------------------------------------


def db_save_subscription(sub: Dict[str, Any]) -> None:
    init_db()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO foul_subscriptions
            (subscription_id, chat_id, email, foul_threshold, player_name, match_id, created_at, active, owner_email)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (subscription_id) DO UPDATE SET
                chat_id = excluded.chat_id,
                email = excluded.email,
                foul_threshold = excluded.foul_threshold,
                player_name = excluded.player_name,
                match_id = excluded.match_id,
                created_at = excluded.created_at,
                active = excluded.active,
                owner_email = excluded.owner_email
            """,
            (
                sub["subscription_id"],
                sub["chat_id"],
                sub.get("email"),
                int(sub["foul_threshold"]),
                sub.get("player_name") or "ANY_PLAYER",
                sub.get("match_id") or "ALL_MATCHES",
                sub["created_at"],
                1 if sub.get("active", True) else 0,
                sub.get("owner_email"),
            ),
        )


def db_list_subscriptions() -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            "SELECT * FROM foul_subscriptions WHERE active = 1 ORDER BY created_at DESC"
        ).fetchall()
    return [
        {
            "subscription_id": r["subscription_id"],
            "chat_id": r["chat_id"],
            "email": r["email"],
            "foul_threshold": r["foul_threshold"],
            "player_name": r["player_name"],
            "match_id": r["match_id"],
            "created_at": r["created_at"],
            "active": bool(r["active"]),
            "owner_email": r["owner_email"],
        }
        for r in rows
    ]


def db_log_dispatch(record: Dict[str, Any]) -> None:
    init_db()
    prov = record.get("provider_response")
    prov_str = json.dumps(prov) if isinstance(prov, (dict, list)) else (str(prov) if prov is not None else "")
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO alert_dispatch_log
            (alert_id, channel, status, chat_id, recipient, message, provider_response, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                record.get("alert_id", ""),
                record.get("channel", "telegram"),
                record.get("status", "unknown"),
                record.get("chat_id"),
                record.get("recipient"),
                record.get("message") or record.get("subject") or "",
                prov_str,
                record.get("timestamp", datetime.now(timezone.utc).isoformat()),
            ),
        )


def db_list_dispatches(limit: int = 50, chat_ids: Optional[List[str]] = None) -> List[Dict[str, Any]]:
    """Lists recent dispatches, optionally restricted to the given chat ids (empty list -> none)."""
    init_db()
    if chat_ids is not None and not chat_ids:
        return []
    with _connect() as conn:
        if chat_ids is None:
            rows = conn.execute(
                "SELECT * FROM alert_dispatch_log ORDER BY id DESC LIMIT ?", (int(limit),)
            ).fetchall()
        else:
            marks = ",".join("?" for _ in chat_ids)
            rows = conn.execute(
                f"SELECT * FROM alert_dispatch_log WHERE chat_id IN ({marks}) ORDER BY id DESC LIMIT ?",
                (*chat_ids, int(limit)),
            ).fetchall()
    return [dict(r) for r in rows]


def db_mark_foul_dedup(dedup_key: str) -> bool:
    """Returns True if this dedup key has NOT yet been processed; marks it atomically."""
    init_db()
    now = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        cur = conn.execute(
            "INSERT INTO foul_dedup (dedup_key, created_at) VALUES (?, ?) ON CONFLICT (dedup_key) DO NOTHING",
            (dedup_key, now),
        )
        return cur.rowcount > 0


# --------------------------------------------------------------------------------------------
# Accounts and favorites
# --------------------------------------------------------------------------------------------


class UserExistsError(Exception):
    """Raised when registering an email that already has a password set."""


def _public_user(row: Any) -> Dict[str, Any]:
    return {
        "email": row["email"],
        "name": row["name"],
        "provider": row["provider"],
        "signedInAt": row["signed_in_at"],
    }


def db_create_user(email: str, name: str, password_hash: str) -> Dict[str, Any]:
    """Creates a password account. Rows left by the old password-less flow can be claimed once."""
    init_db()
    clean_email = email.strip().lower()
    display = name.strip() or clean_email.split("@")[0]
    now = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        row = conn.execute(
            "SELECT password_hash FROM analyst_users WHERE email = ?", (clean_email,)
        ).fetchone()
        if row is not None and row["password_hash"]:
            raise UserExistsError(clean_email)
        # The WHERE clause makes the claim atomic: a concurrent registration that set a password
        # first leaves this upsert with nothing to update.
        cur = conn.execute(
            """
            INSERT INTO analyst_users (email, name, provider, signed_in_at, password_hash, created_at)
            VALUES (?, ?, 'credentials', ?, ?, ?)
            ON CONFLICT (email) DO UPDATE SET
                name = excluded.name,
                provider = excluded.provider,
                signed_in_at = excluded.signed_in_at,
                password_hash = excluded.password_hash,
                created_at = excluded.created_at
            WHERE analyst_users.password_hash IS NULL OR analyst_users.password_hash = ''
            """,
            (clean_email, display, now, password_hash, now),
        )
        if cur.rowcount == 0:
            raise UserExistsError(clean_email)
        created = conn.execute("SELECT * FROM analyst_users WHERE email = ?", (clean_email,)).fetchone()
    return _public_user(created)


def db_get_user_with_hash(email: str) -> Optional[Dict[str, Any]]:
    """Returns the user plus password hash (for login verification only)."""
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM analyst_users WHERE email = ?", (email.strip().lower(),)
        ).fetchone()
    if not row:
        return None
    return {**_public_user(row), "password_hash": row["password_hash"]}


def db_touch_login(email: str) -> None:
    init_db()
    with _connect() as conn:
        conn.execute(
            "UPDATE analyst_users SET signed_in_at = ? WHERE email = ?",
            (datetime.now(timezone.utc).isoformat(), email.strip().lower()),
        )


def db_get_user(email: str) -> Optional[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM analyst_users WHERE email = ?", (email.strip().lower(),)
        ).fetchone()
    return _public_user(row) if row else None


def db_get_profile(email: str) -> Optional[Dict[str, Any]]:
    """The account plus its profile details; None if there is no such account."""
    init_db()
    clean = email.strip().lower()
    with _connect() as conn:
        user = conn.execute("SELECT * FROM analyst_users WHERE email = ?", (clean,)).fetchone()
        if not user:
            return None
        prof = conn.execute("SELECT * FROM user_profiles WHERE email = ?", (clean,)).fetchone()
    try:
        players = json.loads(prof["favorite_players"]) if prof else []
    except (TypeError, ValueError):
        players = []
    return {
        **_public_user(user),
        "createdAt": user["created_at"],
        "bio": prof["bio"] if prof else "",
        "location": prof["location"] if prof else "",
        "favoriteTeam": prof["favorite_team"] if prof else "",
        "favoriteTeamSlug": (prof["favorite_team_slug"] or "") if prof else "",
        "favoriteTeamCrest": (prof["favorite_team_crest"] or "") if prof else "",
        "favoritePlayers": players if isinstance(players, list) else [],
        "avatar": prof["avatar"] if prof else None,
        "updatedAt": prof["updated_at"] if prof else None,
    }


def _ensure_profile_row(conn: _Conn, email: str, now: str) -> None:
    conn.execute(
        "INSERT INTO user_profiles (email, updated_at) VALUES (?, ?) ON CONFLICT (email) DO NOTHING",
        (email, now),
    )


def db_update_profile(
    email: str,
    name: str,
    bio: str,
    location: str,
    favorite_team: str,
    favorite_players: List[Dict[str, Any]],
    favorite_team_slug: str = "",
    favorite_team_crest: str = "",
) -> Optional[Dict[str, Any]]:
    """Saves the editable profile details (not the photo); None if the account does not exist."""
    init_db()
    clean = email.strip().lower()
    now = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        cur = conn.execute("UPDATE analyst_users SET name = ? WHERE email = ?", (name, clean))
        if cur.rowcount == 0:
            return None
        _ensure_profile_row(conn, clean, now)
        conn.execute(
            """
            UPDATE user_profiles
            SET bio = ?, location = ?, favorite_team = ?, favorite_team_slug = ?, favorite_team_crest = ?,
                favorite_players = ?, updated_at = ?
            WHERE email = ?
            """,
            (bio, location, favorite_team, favorite_team_slug, favorite_team_crest,
             json.dumps(favorite_players), now, clean),
        )
    return db_get_profile(clean)


def db_set_avatar(email: str, avatar: Optional[str]) -> bool:
    """Stores (or with None removes) the profile photo; False if the account does not exist."""
    init_db()
    clean = email.strip().lower()
    now = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        if not conn.execute("SELECT 1 FROM analyst_users WHERE email = ?", (clean,)).fetchone():
            return False
        _ensure_profile_row(conn, clean, now)
        conn.execute(
            "UPDATE user_profiles SET avatar = ?, updated_at = ? WHERE email = ?", (avatar, now, clean)
        )
    return True


def db_list_favorites(user_email: str = "guest") -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            "SELECT item_id, name, type, subtitle, href FROM favorites WHERE user_email = ? ORDER BY created_at DESC",
            (user_email.strip().lower() or "guest",),
        ).fetchall()
    return [
        {
            "id": r["item_id"],
            "name": r["name"],
            "type": r["type"],
            "subtitle": r["subtitle"],
            "href": r["href"],
        }
        for r in rows
    ]


def db_toggle_favorite(user_email: str, item: Dict[str, Any]) -> List[Dict[str, Any]]:
    init_db()
    u = user_email.strip().lower() or "guest"
    item_id = item["id"]
    now = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        exists = conn.execute(
            "SELECT 1 FROM favorites WHERE user_email = ? AND item_id = ?",
            (u, item_id),
        ).fetchone()
        if exists:
            conn.execute(
                "DELETE FROM favorites WHERE user_email = ? AND item_id = ?",
                (u, item_id),
            )
        else:
            conn.execute(
                """
                INSERT INTO favorites (user_email, item_id, name, type, subtitle, href, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (user_email, item_id) DO NOTHING
                """,
                (u, item_id, item["name"], item["type"], item["subtitle"], item["href"], now),
            )
    return db_list_favorites(u)
