"""Shared pytest setup: isolate the SQLite state DB and reset in-memory rate limiters per test."""

import os
import tempfile
import uuid
from pathlib import Path

import pytest

# Point the backend at a throwaway database before any backend module touches it,
# so test runs never write users, favorites or alert rules into data/app_state.db.
_TEST_DB_DIR = Path(tempfile.mkdtemp(prefix="pl_analytics_tests_"))
os.environ["APP_DB_PATH"] = str(_TEST_DB_DIR / "app_state_test.db")
# Tests must never write to a real database: an empty DATABASE_URL wins over one in .env
# (backend.main loads .env with setdefault), so the throwaway SQLite file above is used.
os.environ["DATABASE_URL"] = ""
# No background ESPN fetches during tests.
os.environ["WARM_CACHES"] = "0"
os.environ["GOAL_ALERTS"] = "0"


@pytest.fixture(autouse=True)
def _reset_rate_limiters():
    from backend import main

    for limiter in (
        main.auth_rate_limit,
        main.alert_send_rate_limit,
        main.alert_write_rate_limit,
        main.profile_write_rate_limit,
        main.password_reset_rate_limit,
        main.account_change_rate_limit,
    ):
        limiter.reset()
    yield


def register_user(client, email: str = "", password: str = "correct horse battery") -> dict:
    """Registers a fresh account and returns {"email", "password", "headers"}."""
    email = email or f"qa_{uuid.uuid4().hex[:10]}@example.com"
    res = client.post(
        "/api/v1/auth/register",
        json={"email": email, "password": password, "name": "QA Analyst"},
    )
    assert res.status_code == 201, res.text
    token = res.json()["token"]
    return {"email": email, "password": password, "headers": {"Authorization": f"Bearer {token}"}}
