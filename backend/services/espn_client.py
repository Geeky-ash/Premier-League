"""Cached JSON GETs against ESPN's public endpoints, shared by the team, league and player pages."""

import logging
from typing import Any, Dict, Optional

from backend.services.live_scoreboard import _cache_get, _cache_set, _session

logger = logging.getLogger(__name__)

DEFAULT_TTL_SECONDS = 10 * 60


def get_json(url: str, params: Optional[Dict[str, str]] = None, ttl: int = DEFAULT_TTL_SECONDS) -> Optional[Dict[str, Any]]:
    """The response body as JSON (cached for ttl seconds); None on any failure or non-200 answer."""
    key = f"espn_json:{url}:{sorted((params or {}).items())}"
    cached = _cache_get(key)
    if cached is not None:
        return cached
    try:
        resp = _session().get(url, params=params, timeout=8.0)
        if resp.status_code != 200:
            return None
        data = resp.json()
    except Exception as exc:
        logger.debug("ESPN request failed for %s: %s", url, exc)
        return None
    _cache_set(key, data, ttl)
    return data
