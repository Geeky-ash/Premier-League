"""Keeps the leaderboard data warm so "All leagues" and league pages answer instantly.

"All leagues" needs the leaders of 18 competitions; fetched cold from ESPN that takes several
seconds. The server fetches them once at start-up and then again every REFRESH_SECONDS, which
is shorter than the leaders cache lifetime, so visitors always hit the cache. A failed refresh
leaves the previous copy in place. Each pass also looks up minutes played for the per-90
rankings (cached for hours, so most passes only fetch the few that expired).

Set WARM_CACHES=0 to turn this off (the tests do, so they never call ESPN).
"""

from concurrent.futures import ThreadPoolExecutor
import logging
import os

from backend.services.world_leaderboards import CACHE_TTL_SECONDS, WORLD_LEAGUES, fetch_league_leaders, prefetch_minutes

logger = logging.getLogger(__name__)

REFRESH_SECONDS = 25 * 60
assert REFRESH_SECONDS < CACHE_TTL_SECONDS, "refresh must happen before the cached leaders expire"


def warming_enabled() -> bool:
    return os.environ.get("WARM_CACHES", "1").strip().lower() not in ("0", "false", "no", "off")


def warm_leaderboards() -> int:
    """Re-fetches every covered competition's leaders; returns how many succeeded."""
    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(lambda league: fetch_league_leaders(league, force=True), WORLD_LEAGUES))
    ok = sum(r is not None for r in results)
    if ok < len(WORLD_LEAGUES):
        logger.warning("Leaderboard warm-up: %d of %d competitions refreshed", ok, len(WORLD_LEAGUES))
    else:
        logger.info("Leaderboard warm-up: all %d competitions refreshed", ok)
    try:
        # A failed refresh still has the cached copy from the previous pass.
        pairs = [(league, res or fetch_league_leaders(league)) for league, res in zip(WORLD_LEAGUES, results)]
        logger.info("Leaderboard warm-up: minutes known for %d players", prefetch_minutes(pairs))
    except Exception as exc:
        logger.warning("Leaderboard warm-up: minutes lookup failed: %s", exc)
    return ok
