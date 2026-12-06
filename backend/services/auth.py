"""Authentication, authorization and rate limiting helpers (backend/services/auth.py).

- Passwords are hashed with scrypt (stdlib) and a random per-user salt.
- Sessions are stateless bearer tokens: base64url(JSON payload) + "." + HMAC-SHA256 signature,
  signed with AUTH_SECRET_KEY. Without that env var a random per-process key is used, so tokens
  stop working whenever the server restarts (fine for local dev, not for deployment).
- Admin-only operations require the X-Admin-Key header to match ADMIN_API_KEY; when that env var
  is unset, admin operations are disabled entirely.
- RateLimiter is a small in-memory sliding-window limiter keyed by client IP (single process only).
"""

import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import threading
import time
from collections import defaultdict, deque
from typing import Any, Deque, Dict, Optional

from fastapi import Header, HTTPException, Request, status

logger = logging.getLogger("premier_league_auth")

_SCRYPT_N = 2**14
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 32

SESSION_TTL_SECONDS = 12 * 3600
REMEMBER_TTL_SECONDS = 30 * 24 * 3600

_FALLBACK_SECRET = secrets.token_bytes(32)
_warned_fallback = False


def _secret_key() -> bytes:
    global _warned_fallback
    configured = os.getenv("AUTH_SECRET_KEY", "").strip()
    if configured:
        return configured.encode("utf-8")
    if not _warned_fallback:
        logger.warning(
            "AUTH_SECRET_KEY is not set; using a random per-process key. "
            "Sessions will be invalidated on every restart."
        )
        _warned_fallback = True
    return _FALLBACK_SECRET


def _b64e(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64d(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


# --- Passwords ---------------------------------------------------------------

def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=_SCRYPT_N, r=_SCRYPT_R, p=_SCRYPT_P, dklen=_SCRYPT_DKLEN
    )
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${_b64e(salt)}${_b64e(digest)}"


def verify_password(password: str, stored: Optional[str]) -> bool:
    if not stored:
        return False
    try:
        scheme, n, r, p, salt_b64, digest_b64 = stored.split("$")
        if scheme != "scrypt":
            return False
        expected = _b64d(digest_b64)
        actual = hashlib.scrypt(
            password.encode("utf-8"), salt=_b64d(salt_b64), n=int(n), r=int(r), p=int(p), dklen=len(expected)
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


# --- Tokens --------------------------------------------------------------------

def create_token(email: str, ttl_seconds: int = SESSION_TTL_SECONDS, version: int = 0) -> Dict[str, Any]:
    """A signed session token. `version` is the account's session version: changing or resetting
    the password bumps it, which ends every token issued before."""
    now = int(time.time())
    payload = {"sub": email, "iat": now, "exp": now + int(ttl_seconds), "ver": int(version)}
    body = _b64e(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = _b64e(hmac.new(_secret_key(), body.encode("ascii"), hashlib.sha256).digest())
    return {"token": f"{body}.{sig}", "expires_at": payload["exp"]}


def decode_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        body, sig = token.split(".")
        expected = _b64e(hmac.new(_secret_key(), body.encode("ascii"), hashlib.sha256).digest())
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(_b64d(body))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload if isinstance(payload.get("sub"), str) else None
    except (ValueError, TypeError, json.JSONDecodeError):
        return None


def _bearer(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    scheme, _, value = authorization.partition(" ")
    return value.strip() if scheme.lower() == "bearer" and value.strip() else None


def get_current_user_email(authorization: Optional[str] = Header(None)) -> str:
    """FastAPI dependency: returns the signed-in user's email or raises 401.

    The token must also match the account's current session version, so tokens issued before a
    password change or reset, or for a deleted account, stop working.
    """
    from backend.services.database import db_get_token_version

    token = _bearer(authorization)
    payload = decode_token(token) if token else None
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sign in required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        current = db_get_token_version(payload["sub"])
    except Exception as exc:
        logger.error("Session check failed: account database unavailable: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Accounts are unavailable right now. Please try again shortly.",
        )
    if current is None or int(payload.get("ver", 0)) != current:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your session has ended. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return payload["sub"]


def is_admin(x_admin_key: Optional[str]) -> bool:
    configured = os.getenv("ADMIN_API_KEY", "").strip()
    return bool(configured and x_admin_key and hmac.compare_digest(configured, x_admin_key.strip()))


# --- Rate limiting ---------------------------------------------------------------

def client_ip(request: Request) -> str:
    """The caller's IP address, as seen through `TRUSTED_PROXY_HOPS` reverse proxies.

    Behind a hosting proxy every request arrives from the proxy's own address, so per-IP rate limits
    would lump all users together. Each trusted proxy appends the address it received the request
    from to X-Forwarded-For, so with N trusted proxies the client is the N-th entry from the right.
    Entries further left are supplied by the client and are never trusted. Default 0 (no proxy).
    """
    direct = request.client.host if request.client else "unknown"
    try:
        hops = max(0, int(os.getenv("TRUSTED_PROXY_HOPS", "0") or 0))
    except ValueError:
        hops = 0
    if hops == 0:
        return direct
    forwarded = [h.strip() for h in request.headers.get("x-forwarded-for", "").split(",") if h.strip()]
    if len(forwarded) < hops:
        return direct
    return forwarded[-hops]


class RateLimiter:
    """FastAPI dependency allowing `max_calls` per `window_seconds` for each client IP."""

    def __init__(self, name: str, max_calls: int, window_seconds: float) -> None:
        self.name = name
        self.max_calls = max_calls
        self.window = window_seconds
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def __call__(self, request: Request) -> None:
        if os.getenv("RATE_LIMIT_DISABLED", "").lower() in ("1", "true", "yes"):
            return
        client = client_ip(request)
        now = time.monotonic()
        with self._lock:
            hits = self._hits[client]
            while hits and now - hits[0] > self.window:
                hits.popleft()
            if len(hits) >= self.max_calls:
                retry = max(1, int(self.window - (now - hits[0])))
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Too many requests to {self.name}; try again in {retry}s",
                    headers={"Retry-After": str(retry)},
                )
            hits.append(now)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()
