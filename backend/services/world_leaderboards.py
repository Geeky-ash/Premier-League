"""Live goal and assist leaderboards for leagues around the world (current season, from ESPN).

ESPN publishes the top 50 scorers and top 50 assist providers of each competition. Goal
contributions (goals + assists) are computed from the union of both lists, which covers every
player near the top of that ranking. "All leagues" merges the domestic leagues below (cups are
left out so a player's goals are not counted twice).
"""

from concurrent.futures import ThreadPoolExecutor
import logging
from typing import Any, Dict, List, Optional

from backend.services.live_scoreboard import ESPN_SITE_BASE, _cache_get, _cache_set, _session, _slugify

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 30 * 60
WORLD_CATEGORIES = ("goals", "assists", "goal_contributions")

# slug, ESPN code, display name, country/region, kind ("league" or "cup")
WORLD_LEAGUES: List[Dict[str, str]] = [
    {"slug": "premier-league", "code": "eng.1", "name": "Premier League", "region": "England", "kind": "league"},
    {"slug": "la-liga", "code": "esp.1", "name": "La Liga", "region": "Spain", "kind": "league"},
    {"slug": "bundesliga", "code": "ger.1", "name": "Bundesliga", "region": "Germany", "kind": "league"},
    {"slug": "serie-a", "code": "ita.1", "name": "Serie A", "region": "Italy", "kind": "league"},
    {"slug": "ligue-1", "code": "fra.1", "name": "Ligue 1", "region": "France", "kind": "league"},
    {"slug": "primeira-liga", "code": "por.1", "name": "Primeira Liga", "region": "Portugal", "kind": "league"},
    {"slug": "eredivisie", "code": "ned.1", "name": "Eredivisie", "region": "Netherlands", "kind": "league"},
    {"slug": "belgian-pro-league", "code": "bel.1", "name": "Belgian Pro League", "region": "Belgium", "kind": "league"},
    {"slug": "super-lig", "code": "tur.1", "name": "Süper Lig", "region": "Turkey", "kind": "league"},
    {"slug": "scottish-premiership", "code": "sco.1", "name": "Scottish Premiership", "region": "Scotland", "kind": "league"},
    {"slug": "championship", "code": "eng.2", "name": "Championship", "region": "England", "kind": "league"},
    {"slug": "saudi-pro-league", "code": "ksa.1", "name": "Saudi Pro League", "region": "Saudi Arabia", "kind": "league"},
    {"slug": "mls", "code": "usa.1", "name": "MLS", "region": "USA", "kind": "league"},
    {"slug": "liga-mx", "code": "mex.1", "name": "Liga MX", "region": "Mexico", "kind": "league"},
    {"slug": "brasileirao", "code": "bra.1", "name": "Brasileirão", "region": "Brazil", "kind": "league"},
    {"slug": "argentine-primera", "code": "arg.1", "name": "Liga Profesional", "region": "Argentina", "kind": "league"},
    {"slug": "j1-league", "code": "jpn.1", "name": "J1 League", "region": "Japan", "kind": "league"},
    {"slug": "indian-super-league", "code": "ind.1", "name": "Indian Super League", "region": "India", "kind": "league"},
    {"slug": "champions-league", "code": "uefa.champions", "name": "Champions League", "region": "Europe", "kind": "cup"},
    {"slug": "europa-league", "code": "uefa.europa", "name": "Europa League", "region": "Europe", "kind": "cup"},
    {"slug": "conference-league", "code": "uefa.europa.conf", "name": "Conference League", "region": "Europe", "kind": "cup"},
]
LEAGUES_BY_SLUG = {l["slug"]: l for l in WORLD_LEAGUES}
ALL_LEAGUES_SLUG = "all"


def _stat(stats: List[Dict[str, Any]], name: str) -> int:
    for s in stats or []:
        if s.get("name") == name:
            try:
                return int(round(float(s.get("value") or 0)))
            except (TypeError, ValueError):
                return 0
    return 0


def parse_leaders(payload: Dict[str, Any], league: Dict[str, str]) -> List[Dict[str, Any]]:
    """One record per player from ESPN's goals and assists leader lists."""
    players: Dict[str, Dict[str, Any]] = {}
    for category in payload.get("stats") or []:
        for entry in category.get("leaders") or []:
            athlete = entry.get("athlete") or {}
            aid = str(athlete.get("id") or "").strip()
            name = (athlete.get("displayName") or athlete.get("shortName") or "").strip()
            if not aid or not name:
                continue
            team = athlete.get("team") or {}
            logos = team.get("logos") or []
            stats = athlete.get("statistics") or []
            rec = players.setdefault(aid, {
                "espn_id": aid,
                "player_slug": f"espn-{aid}-{_slugify(name)}",
                "name": name,
                "club": team.get("displayName") or team.get("name") or "",
                "team_logo": logos[0].get("href") if logos else "",
                "league": league["name"],
                "league_slug": league["slug"],
                "appearances": 0,
                "goals": 0,
                "assists": 0,
            })
            rec["appearances"] = max(rec["appearances"], _stat(stats, "appearances"))
            rec["goals"] = max(rec["goals"], _stat(stats, "totalGoals"))
            rec["assists"] = max(rec["assists"], _stat(stats, "goalAssists"))
    for rec in players.values():
        rec["goal_contributions"] = rec["goals"] + rec["assists"]
    return list(players.values())


def fetch_league_leaders(league: Dict[str, str]) -> Optional[Dict[str, Any]]:
    """Leaders and season name for one competition (cached); None if ESPN could not be reached."""
    key = f"world_leaders:{league['code']}"
    cached = _cache_get(key)
    if cached is not None:
        return cached
    try:
        resp = _session().get(f"{ESPN_SITE_BASE}/{league['code']}/statistics", timeout=8.0)
        if resp.status_code != 200:
            logger.warning("ESPN leaders %s returned HTTP %s", league["code"], resp.status_code)
            return None
        payload = resp.json()
    except Exception as exc:
        logger.warning("ESPN leaders fetch failed for %s: %s", league["code"], exc)
        return None
    season = (payload.get("season") or {}).get("displayName") or ""
    out = {"season": season, "players": parse_leaders(payload, league)}
    _cache_set(key, out, CACHE_TTL_SECONDS)
    return out


def rank(players: List[Dict[str, Any]], category: str, limit: int) -> List[Dict[str, Any]]:
    """Highest value first; ties go to the player with fewer appearances, then by name."""
    eligible = [p for p in players if p.get(category, 0) > 0]
    eligible.sort(key=lambda p: (-p[category], p["appearances"] or 999, p["name"]))
    return eligible[:limit]


def world_leaderboard(league_slug: str, category: str, limit: int) -> Dict[str, Any]:
    """Ranked leaders for one competition, or for all domestic leagues combined."""
    if league_slug == ALL_LEAGUES_SLUG:
        targets = [l for l in WORLD_LEAGUES if l["kind"] == "league"]
    else:
        targets = [LEAGUES_BY_SLUG[league_slug]]
    with ThreadPoolExecutor(max_workers=min(8, len(targets))) as pool:
        results = list(pool.map(fetch_league_leaders, targets))
    players: List[Dict[str, Any]] = []
    seasons = []
    missing = []
    for league, res in zip(targets, results):
        if res is None:
            missing.append(league["name"])
            continue
        players.extend(res["players"])
        if res["season"]:
            seasons.append(res["season"])
    if league_slug == ALL_LEAGUES_SLUG:
        season = "Current season"
        name = "All leagues"
    else:
        season = seasons[0] if seasons else None
        name = targets[0]["name"]
    return {
        "league_name": name,
        "season": season,
        "leaders": rank(players, category, limit),
        "unavailable_leagues": missing,
    }
