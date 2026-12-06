"""Real league pages for the 21 competitions the leaderboards cover, from ESPN.

Standings come with every group (MLS conferences, Argentine zones, the Champions League table)
and ESPN's qualification notes; recent results and upcoming fixtures come from the league's
match calendar (ESPN's scoreboard takes one day at a time); top scorers and assist leaders come
from the same feed as the leaderboards.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import logging
from typing import Any, Dict, List, Optional

from backend.services.espn_client import get_json
from backend.services.live_scoreboard import ESPN_SITE_BASE, ESPN_STANDINGS_BASE, _cache_get, _cache_set, _slugify
from backend.services.world_leaderboards import LEAGUES_BY_SLUG, fetch_league_leaders, rank

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 5 * 60
MATCHDAYS_EACH_WAY = 3
SCAN_DAYS_BACK = 14  # cup matchdays can be two weeks apart
SCAN_DAYS_AHEAD = 10
PAST_DAY_TTL_SECONDS = 6 * 60 * 60  # finished results do not change
LEADERS_PER_LIST = 10


class LeagueNotFound(Exception):
    """The slug is not one of the covered competitions."""


class LeagueDataUnavailable(Exception):
    """ESPN could not be reached for this league."""


def _num(stats: Dict[str, Any], name: str) -> Optional[int]:
    try:
        return int(float(stats[name]))
    except (KeyError, TypeError, ValueError):
        return None


def _team_ref(team: Dict[str, Any]) -> Dict[str, Any]:
    name = team.get("displayName") or team.get("name") or "TBD"
    logos = team.get("logos") or []
    logo = logos[0].get("href") if logos and isinstance(logos[0], dict) else (team.get("logo") or "")
    return {"name": name, "short_name": team.get("shortDisplayName") or name, "slug": _slugify(name), "logo": logo or ""}


def parse_standings(payload: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Every table in ESPN's standings answer: [{name, rows}]."""
    if not payload:
        return []
    children = payload.get("children") or []
    blocks = children if children else [payload]
    groups = []
    for block in blocks:
        entries = ((block.get("standings") or {}).get("entries")) or []
        rows = []
        for idx, entry in enumerate(entries, start=1):
            stats = {s.get("name"): s.get("value") for s in entry.get("stats") or []}
            gf, ga = _num(stats, "pointsFor"), _num(stats, "pointsAgainst")
            note = entry.get("note") or None
            rows.append({
                "rank": _num(stats, "rank") or idx,
                "team": _team_ref(entry.get("team") or {}),
                "played": _num(stats, "gamesPlayed"),
                "wins": _num(stats, "wins"),
                "draws": _num(stats, "ties"),
                "losses": _num(stats, "losses"),
                "goals_for": gf,
                "goals_against": ga,
                "goal_difference": _num(stats, "pointDifferential") if "pointDifferential" in stats else (gf - ga if gf is not None and ga is not None else None),
                "points": _num(stats, "points"),
                "note": {"description": note.get("description") or "", "color": note.get("color") or ""} if note else None,
            })
        rows.sort(key=lambda r: r["rank"])
        if rows:
            groups.append({"name": block.get("name") or "", "rows": rows})
    return groups


def matchdays(calendar: List[Any], today: str, each_way: int = MATCHDAYS_EACH_WAY) -> List[str]:
    """YYYYMMDD keys for the last few match dates up to today and the next few after it.

    League calendars list every match date. Cup calendars list stages (date ranges) instead,
    so for those every day from SCAN_DAYS_BACK before today to SCAN_DAYS_AHEAD after is checked.
    """
    days = set()
    for entry in calendar or []:
        if isinstance(entry, str) and len(entry) >= 10:
            days.add(entry[:10].replace("-", ""))
    if len(days) <= 1:
        base = datetime.strptime(today, "%Y%m%d")
        return [(base + timedelta(days=offset)).strftime("%Y%m%d") for offset in range(-SCAN_DAYS_BACK, SCAN_DAYS_AHEAD + 1)]
    ordered = sorted(days)
    past = [d for d in ordered if d <= today][-each_way:]
    future = [d for d in ordered if d > today][:each_way]
    return past + future


def parse_match(ev: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    comps = ev.get("competitions") or []
    if not comps:
        return None
    c0 = comps[0]
    competitors = c0.get("competitors") or []
    home = next((c for c in competitors if c.get("homeAway") == "home"), None)
    away = next((c for c in competitors if c.get("homeAway") == "away"), None)
    if not home or not away:
        return None
    status = (c0.get("status") or {}).get("type") or {}
    state = status.get("state") or ""

    def side(c: Dict[str, Any]) -> Dict[str, Any]:
        raw = c.get("score")
        value = raw.get("value") if isinstance(raw, dict) else raw
        try:
            score = int(float(value)) if state in ("in", "post") else None
        except (TypeError, ValueError):
            score = None
        return {**_team_ref(c.get("team") or {}), "score": score, "winner": bool(c.get("winner"))}

    return {
        "id": str(ev.get("id") or c0.get("id") or ""),
        "date": ev.get("date") or c0.get("date") or "",
        "state": state,
        "status_detail": status.get("shortDetail") or status.get("detail") or "",
        "completed": bool(status.get("completed")) or state == "post",
        "stadium": (c0.get("venue") or {}).get("fullName") or "",
        "home": side(home),
        "away": side(away),
    }


def _leaders(league: Dict[str, str]) -> Dict[str, List[Dict[str, Any]]]:
    data = fetch_league_leaders(league)
    players = (data or {}).get("players") or []
    out = {}
    for category in ("goals", "assists"):
        out[category] = [
            {
                "name": p["name"],
                "player_slug": p["player_slug"],
                "club": p["club"],
                "team_logo": p["team_logo"],
                "value": p[category],
                "appearances": p["appearances"],
                "photo": p.get("photo"),
            }
            for p in rank(players, category, LEADERS_PER_LIST)
        ]
    return out


def get_league_profile(slug: str) -> Dict[str, Any]:
    """Everything the league page shows. Raises LeagueNotFound or LeagueDataUnavailable."""
    clean = (slug or "").strip().lower()
    league = LEAGUES_BY_SLUG.get(clean)
    if not league:
        raise LeagueNotFound(clean)
    cache_key = f"league_profile:v1:{clean}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    code = league["code"]
    with ThreadPoolExecutor(max_workers=3) as pool:
        f_board = pool.submit(get_json, f"{ESPN_SITE_BASE}/{code}/scoreboard", None, 60)
        f_table = pool.submit(get_json, f"{ESPN_STANDINGS_BASE}/{code}/standings", None, CACHE_TTL_SECONDS)
        f_leaders = pool.submit(_leaders, league)
        board = f_board.result() or {}
        standings = parse_standings(f_table.result())
        leaders = f_leaders.result()

    if not board and not standings:
        raise LeagueDataUnavailable(clean)

    meta = (board.get("leagues") or [{}])[0]
    today = datetime.now(timezone.utc).strftime("%Y%m%d")
    days = matchdays(meta.get("calendar") or [], today)

    matches: Dict[str, Dict[str, Any]] = {}
    for ev in board.get("events") or []:
        m = parse_match(ev)
        if m and m["id"]:
            matches[m["id"]] = m
    if days:
        with ThreadPoolExecutor(max_workers=min(8, len(days))) as pool:
            pages = pool.map(
                lambda d: get_json(f"{ESPN_SITE_BASE}/{code}/scoreboard", {"dates": d}, 120 if d >= today else PAST_DAY_TTL_SECONDS),
                days,
            )
            for page in pages:
                for ev in (page or {}).get("events") or []:
                    m = parse_match(ev)
                    if m and m["id"]:
                        matches[m["id"]] = m

    live = sorted((m for m in matches.values() if m["state"] == "in"), key=lambda m: m["date"])
    results = sorted((m for m in matches.values() if m["completed"]), key=lambda m: m["date"], reverse=True)
    fixtures = sorted((m for m in matches.values() if m["state"] == "pre"), key=lambda m: m["date"])

    logos = meta.get("logos") or []
    profile = {
        "league": {
            "slug": clean,
            "code": code,
            "name": league["name"],
            "region": league["region"],
            "kind": league["kind"],
            "season": (meta.get("season") or {}).get("displayName") or "",
            "logo": logos[0].get("href") if logos else "",
        },
        "standings": standings,
        "live": live,
        "results": results[:20],
        "fixtures": fixtures[:20],
        "leaders": leaders,
        "source": "ESPN",
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    _cache_set(cache_key, profile, 60 if live else CACHE_TTL_SECONDS)
    return profile
