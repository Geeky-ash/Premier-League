"""SQLite Persistence Engine for PlayerStats Enterprise (backend/services/database.py).

Stores persistent application state across server restarts:
- In-Play Foul Alert Subscriptions & Dispatch Log History
- Background Poller Deduplication Keys (prevents duplicate Telegram alerts)
- Analyst Session Profiles & Starred Favorites
"""

from datetime import datetime, timezone
import json
import os
from pathlib import Path
import sqlite3
import threading
from typing import Any, Dict, List, Optional

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_DB_PATH = PROJECT_ROOT / "data" / "app_state.db"
_DB_LOCK = threading.Lock()


def _db_path() -> Path:
    custom = os.getenv("APP_DB_PATH")
    return Path(custom) if custom else DEFAULT_DB_PATH


def _connect() -> sqlite3.Connection:
    path = _db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    """Initializes SQLite tables idempotently."""
    with _DB_LOCK:
        with _connect() as conn:
            conn.executescript(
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
                );

                CREATE TABLE IF NOT EXISTS alert_dispatch_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    alert_id TEXT NOT NULL,
                    channel TEXT NOT NULL,
                    status TEXT NOT NULL,
                    chat_id TEXT,
                    recipient TEXT,
                    message TEXT NOT NULL,
                    provider_response TEXT,
                    timestamp TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS foul_dedup (
                    dedup_key TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS analyst_users (
                    email TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    provider TEXT NOT NULL DEFAULT 'credentials',
                    signed_in_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS favorites (
                    user_email TEXT NOT NULL,
                    item_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    type TEXT NOT NULL,
                    subtitle TEXT NOT NULL,
                    href TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (user_email, item_id)
                );
                """
            )
            _migrate(conn)


def _columns(conn: sqlite3.Connection, table: str) -> List[str]:
    return [r["name"] for r in conn.execute(f"PRAGMA table_info({table})").fetchall()]


def _migrate(conn: sqlite3.Connection) -> None:
    """Adds columns introduced after the first schema version (idempotent)."""
    user_cols = _columns(conn, "analyst_users")
    if "password_hash" not in user_cols:
        conn.execute("ALTER TABLE analyst_users ADD COLUMN password_hash TEXT")
    if "created_at" not in user_cols:
        conn.execute("ALTER TABLE analyst_users ADD COLUMN created_at TEXT")
    if "owner_email" not in _columns(conn, "foul_subscriptions"):
        conn.execute("ALTER TABLE foul_subscriptions ADD COLUMN owner_email TEXT")


def db_save_subscription(sub: Dict[str, Any]) -> None:
    init_db()
    with _DB_LOCK:
        with _connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO foul_subscriptions
                (subscription_id, chat_id, email, foul_threshold, player_name, match_id, created_at, active, owner_email)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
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
    with _DB_LOCK:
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
    with _DB_LOCK:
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
    with _DB_LOCK:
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
    with _DB_LOCK:
        with _connect() as conn:
            cur = conn.execute(
                "INSERT OR IGNORE INTO foul_dedup (dedup_key, created_at) VALUES (?, ?)",
                (dedup_key, now),
            )
            return cur.rowcount > 0


class UserExistsError(Exception):
    """Raised when registering an email that already has a password set."""


def _public_user(row: sqlite3.Row) -> Dict[str, Any]:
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
    with _DB_LOCK:
        with _connect() as conn:
            row = conn.execute(
                "SELECT password_hash FROM analyst_users WHERE email = ?", (clean_email,)
            ).fetchone()
            if row is not None and row["password_hash"]:
                raise UserExistsError(clean_email)
            conn.execute(
                """
                INSERT OR REPLACE INTO analyst_users
                (email, name, provider, signed_in_at, password_hash, created_at)
                VALUES (?, ?, 'credentials', ?, ?, ?)
                """,
                (clean_email, display, now, password_hash, now),
            )
            created = conn.execute("SELECT * FROM analyst_users WHERE email = ?", (clean_email,)).fetchone()
    return _public_user(created)


def db_get_user_with_hash(email: str) -> Optional[Dict[str, Any]]:
    """Returns the user plus password hash (for login verification only)."""
    init_db()
    with _DB_LOCK:
        with _connect() as conn:
            row = conn.execute(
                "SELECT * FROM analyst_users WHERE email = ?", (email.strip().lower(),)
            ).fetchone()
    if not row:
        return None
    return {**_public_user(row), "password_hash": row["password_hash"]}


def db_touch_login(email: str) -> None:
    init_db()
    with _DB_LOCK:
        with _connect() as conn:
            conn.execute(
                "UPDATE analyst_users SET signed_in_at = ? WHERE email = ?",
                (datetime.now(timezone.utc).isoformat(), email.strip().lower()),
            )


def db_get_user(email: str) -> Optional[Dict[str, Any]]:
    init_db()
    with _DB_LOCK:
        with _connect() as conn:
            row = conn.execute(
                "SELECT * FROM analyst_users WHERE email = ?", (email.strip().lower(),)
            ).fetchone()
    return _public_user(row) if row else None


def db_list_favorites(user_email: str = "guest") -> List[Dict[str, Any]]:
    init_db()
    with _DB_LOCK:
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
    with _DB_LOCK:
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
                    """,
                    (u, item_id, item["name"], item["type"], item["subtitle"], item["href"], now),
                )
    return db_list_favorites(u)
