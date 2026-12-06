"""Live goal and assist leaderboards for leagues around the world (current season, from ESPN).

ESPN publishes the top 50 scorers and top 50 assist providers of each competition. Goal
contributions (goals + assists) are computed from the union of both lists, which covers every
player near the top of that ranking. The combined views ("All leagues", "European leagues",
"Americas", "Asia") merge domestic leagues only (cups are left out so a player's goals are not
counted twice). European leagues are kept apart because calendar-year leagues (MLS, Brazil,
Argentina) are at the end of their season while European ones are halfway through.

Per-90 rates use minutes from ESPN's stats API (one request per player, cached for hours) for each
league's top scorers and assist providers, and need at least MIN_MINUTES_PER90 minutes.
"""

from concurrent.futures import Future, ThreadPoolExecutor, wait
import logging
import threading
from typing import Any, Dict, List, Optional, Tuple

from backend.services.live_scoreboard import ESPN_SITE_BASE, _cache_get, _cache_set, _session, _slugify

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 30 * 60
PER90_CATEGORIES = {"goals_per90": "goals", "assists_per90": "assists", "contributions_per90": "goal_contributions"}
WORLD_CATEGORIES = ("goals", "assists", "goal_contributions", *PER90_CATEGORIES)
MIN_MINUTES_PER90 = 450  # five full matches
MINUTES_TTL_SECONDS = 6 * 60 * 60
MINUTES_CANDIDATES_PER_LIST = 40
# How long a per-90 request waits for minutes it doesn't have yet (a cold "European leagues"
# needs about 900 lookups); the rest keep loading in the background.
MINUTES_BUDGET_SECONDS = 8.0
ESPN_CORE_LEAGUES = "https://sports.core.api.espn.com/v2/sports/soccer/leagues"

# slug, ESPN code, display name, country/region, group (europe/americas/asia), kind ("league" or "cup")
WORLD_LEAGUES: List[Dict[str, str]] = [
    {"slug": "premier-league", "code": "eng.1", "name": "Premier League", "region": "England", "group": "europe", "kind": "league"},
    {"slug": "la-liga", "code": "esp.1", "name": "La Liga", "region": "Spain", "group": "europe", "kind": "league"},
    {"slug": "bundesliga", "code": "ger.1", "name": "Bundesliga", "region": "Germany", "group": "europe", "kind": "league"},
    {"slug": "serie-a", "code": "ita.1", "name": "Serie A", "region": "Italy", "group": "europe", "kind": "league"},
    {"slug": "ligue-1", "code": "fra.1", "name": "Ligue 1", "region": "France", "group": "europe", "kind": "league"},
    {"slug": "primeira-liga", "code": "por.1", "name": "Primeira Liga", "region": "Portugal", "group": "europe", "kind": "league"},
    {"slug": "eredivisie", "code": "ned.1", "name": "Eredivisie", "region": "Netherlands", "group": "europe", "kind": "league"},
    {"slug": "belgian-pro-league", "code": "bel.1", "name": "Belgian Pro League", "region": "Belgium", "group": "europe", "kind": "league"},
    {"slug": "super-lig", "code": "tur.1", "name": "Süper Lig", "region": "Turkey", "group": "europe", "kind": "league"},
    {"slug": "scottish-premiership", "code": "sco.1", "name": "Scottish Premiership", "region": "Scotland", "group": "europe", "kind": "league"},
    {"slug": "championship", "code": "eng.2", "name": "Championship", "region": "England", "group": "europe", "kind": "league"},
    {"slug": "saudi-pro-league", "code": "ksa.1", "name": "Saudi Pro League", "region": "Saudi Arabia", "group": "asia", "kind": "league"},
    {"slug": "mls", "code": "usa.1", "name": "MLS", "region": "USA", "group": "americas", "kind": "league"},
    {"slug": "liga-mx", "code": "mex.1", "name": "Liga MX", "region": "Mexico", "group": "americas", "kind": "league"},
    {"slug": "brasileirao", "code": "bra.1", "name": "Brasileirão", "region": "Brazil", "group": "americas", "kind": "league"},
    {"slug": "argentine-primera", "code": "arg.1", "name": "Liga Profesional", "region": "Argentina", "group": "americas", "kind": "league"},
    {"slug": "j1-league", "code": "jpn.1", "name": "J1 League", "region": "Japan", "group": "asia", "kind": "league"},
    {"slug": "indian-super-league", "code": "ind.1", "name": "Indian Super League", "region": "India", "group": "asia", "kind": "league"},
    {"slug": "champions-league", "code": "uefa.champions", "name": "Champions League", "region": "Europe", "group": "europe", "kind": "cup"},
    {"slug": "europa-league", "code": "uefa.europa", "name": "Europa League", "region": "Europe", "group": "europe", "kind": "cup"},
    {"slug": "conference-league", "code": "uefa.europa.conf", "name": "Conference League", "region": "Europe", "group": "europe", "kind": "cup"},
]
LEAGUES_BY_SLUG = {l["slug"]: l for l in WORLD_LEAGUES}
ALL_LEAGUES_SLUG = "all"
# Combined views of domestic leagues: slug -> (name, group or None for every league).
LEAGUE_GROUPS = {
    "all-europe": ("European leagues", "europe"),
    "all-americas": ("Americas", "americas"),
    "all-asia": ("Asia", "asia"),
    ALL_LEAGUES_SLUG: ("All leagues", None),
}


def is_leaderboard_slug(slug: str) -> bool:
    return slug in LEAGUE_GROUPS or slug in LEAGUES_BY_SLUG


def leagues_for(slug: str) -> List[Dict[str, str]]:
    if slug in LEAGUE_GROUPS:
        group = LEAGUE_GROUPS[slug][1]
        return [l for l in WORLD_LEAGUES if l["kind"] == "league" and (group is None or l["group"] == group)]
    return [LEAGUES_BY_SLUG[slug]]


def _curated_photo(name: str) -> str:
    try:
        from backend.services.global_football import curated_player_photo
        return curated_player_photo(name) or ""
    except Exception:
        return ""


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
                # ESPN has no headshot for many players; the site's curated photos fill some gaps.
                "photo": _curated_photo(name),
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


def fetch_league_leaders(league: Dict[str, str], force: bool = False) -> Optional[Dict[str, Any]]:
    """Leaders and season name for one competition (cached); None if ESPN could not be reached.

    force=True skips the cache (the background refresher uses it); a failed fetch leaves the
    cached copy in place.
    """
    key = f"world_leaders:{league['code']}"
    cached = None if force else _cache_get(key)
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
    season_info = payload.get("season") or {}
    out = {
        "season": season_info.get("displayName") or "",
        "season_year": season_info.get("year"),
        "season_type": season_info.get("type"),
        "players": parse_leaders(payload, league),
    }
    _cache_set(key, out, CACHE_TTL_SECONDS)
    return out


def fetch_minutes(league: Dict[str, str], year: Any, season_type: Any, aid: str, fetch: bool = True) -> Optional[int]:
    """Minutes played this season in one competition (ESPN stats API), cached; None if unknown."""
    key = f"espn_minutes:{league['code']}:{year}:{season_type}:{aid}"
    cached = _cache_get(key)
    if cached is not None:
        return cached if cached >= 0 else None
    if not fetch or not year or not season_type:
        return None
    url = f"{ESPN_CORE_LEAGUES}/{league['code']}/seasons/{year}/types/{season_type}/athletes/{aid}/statistics"
    minutes = -1
    try:
        resp = _session().get(url, timeout=6.0)
        if resp.status_code == 200:
            for cat in (resp.json().get("splits") or {}).get("categories") or []:
                for stat in cat.get("stats") or []:
                    if stat.get("name") == "minutes":
                        minutes = int(round(float(stat.get("value") or 0)))
        elif resp.status_code != 404:
            return None  # a server problem: try again next time instead of caching "unknown"
    except Exception as exc:
        logger.debug("ESPN minutes fetch failed for %s/%s: %s", league["code"], aid, exc)
        return None
    _cache_set(key, minutes, MINUTES_TTL_SECONDS)
    return minutes if minutes >= 0 else None


def minutes_candidates(players: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """The players whose minutes are looked up: each league's top scorers and assist providers."""
    picked: Dict[str, Dict[str, Any]] = {}
    for category in ("goals", "assists"):
        for p in rank(players, category, MINUTES_CANDIDATES_PER_LIST):
            picked.setdefault(p["espn_id"], p)
    return list(picked.values())


# One shared pool for minutes lookups, so a visitor's request and the background refresher never
# fetch the same player twice at once, and a lookup that outlives a request still fills the cache.
_MINUTES_POOL = ThreadPoolExecutor(max_workers=16, thread_name_prefix="espn-minutes")
_minutes_inflight: Dict[str, "Future[Optional[int]]"] = {}
_minutes_lock = threading.Lock()


def _minutes_future(league: Dict[str, str], data: Dict[str, Any], p: Dict[str, Any]) -> "Future[Optional[int]]":
    year, season_type, aid = data.get("season_year"), data.get("season_type"), p["espn_id"]
    key = f"{league['code']}:{year}:{season_type}:{aid}"
    with _minutes_lock:
        running = _minutes_inflight.get(key)
        if running is not None:
            return running
        future = _MINUTES_POOL.submit(fetch_minutes, league, year, season_type, aid, True)
        _minutes_inflight[key] = future

    def done(_: Any) -> None:
        with _minutes_lock:
            _minutes_inflight.pop(key, None)

    future.add_done_callback(done)
    return future


def league_minutes(jobs: List[Any], fetch: bool, budget: Optional[float] = None) -> Tuple[Dict[Any, Optional[int]], int]:
    """Minutes for (league, leaders data, player) jobs, keyed (league code, espn id).

    Returns (minutes, still_loading). With fetch, missing minutes are looked up; with a budget
    (seconds) it answers when the budget runs out, and the lookups still running finish in the
    background, so the next request has them.
    """
    out: Dict[Any, Optional[int]] = {}
    pending = []
    for league, data, p in jobs:
        key = (league["code"], p["espn_id"])
        cached = fetch_minutes(league, data.get("season_year"), data.get("season_type"), p["espn_id"], fetch=False)
        if cached is not None or not fetch:
            out[key] = cached
        else:
            pending.append((key, _minutes_future(league, data, p)))
    if pending:
        wait([f for _, f in pending], timeout=budget)
    loading = 0
    for key, future in pending:
        if future.done():
            out[key] = future.result()
        else:
            out[key] = None
            loading += 1
    return out, loading


def prefetch_minutes(pairs: List[Any]) -> int:
    """Looks up minutes for every league's candidates (used by the background refresher)."""
    jobs = [(league, data, p) for league, data in pairs if data for p in minutes_candidates(data["players"])]
    found, _ = league_minutes(jobs, fetch=True)
    return sum(1 for v in found.values() if v is not None)


def per90(p: Dict[str, Any], base: str) -> Optional[float]:
    minutes = p.get("minutes")
    if not minutes or minutes < MIN_MINUTES_PER90:
        return None
    return round(p.get(base, 0) * 90 / minutes, 2)


def rank(players: List[Dict[str, Any]], category: str, limit: int) -> List[Dict[str, Any]]:
    """Highest value first; ties go to the player with fewer appearances, then by name.

    Per-90 categories rank players with at least MIN_MINUTES_PER90 known minutes; ties go to the
    player with more minutes.
    """
    if category in PER90_CATEGORIES:
        base = PER90_CATEGORIES[category]
        rated = []
        for p in players:
            value = per90(p, base)
            if value is not None and value > 0:
                rated.append({**p, category: value})
        rated.sort(key=lambda p: (-p[category], -(p.get("minutes") or 0), p["name"]))
        return rated[:limit]
    eligible = [p for p in players if p.get(category, 0) > 0]
    eligible.sort(key=lambda p: (-p[category], p["appearances"] or 999, p["name"]))
    return eligible[:limit]


def world_leaderboard(league_slug: str, category: str, limit: int) -> Dict[str, Any]:
    """Ranked leaders for one competition, or for a combined view of domestic leagues."""
    targets = leagues_for(league_slug)
    with ThreadPoolExecutor(max_workers=min(8, len(targets))) as pool:
        results = list(pool.map(fetch_league_leaders, targets))
    loaded = [(league, res) for league, res in zip(targets, results) if res is not None]
    missing = [league["name"] for league, res in zip(targets, results) if res is None]

    # Minutes: looked up now for per-90 rankings; otherwise only what is already cached.
    jobs = [(league, res, p) for league, res in loaded for p in minutes_candidates(res["players"])]
    is_per90 = category in PER90_CATEGORIES
    minutes, loading = league_minutes(jobs, fetch=is_per90, budget=MINUTES_BUDGET_SECONDS if is_per90 else None)

    players: List[Dict[str, Any]] = []
    seasons = []
    for league, res in loaded:
        for p in res["players"]:
            players.append({**p, "minutes": minutes.get((league["code"], p["espn_id"]))})
        if res["season"]:
            seasons.append({"league": league["name"], "season": res["season"]})
    if league_slug in LEAGUE_GROUPS:
        season = "Current season"
        name = LEAGUE_GROUPS[league_slug][0]
    else:
        season = seasons[0]["season"] if seasons else None
        name = targets[0]["name"]
    return {
        "league_name": name,
        "season": season,
        "seasons": seasons,
        "leaders": rank(players, category, limit),
        "unavailable_leagues": missing,
        "minutes_loading": loading,
    }
