"""Real team pages for any club or national team, from ESPN's public soccer endpoints.

A club's ESPN "default league" is sometimes a cup (Boca Juniors' is the CONMEBOL Recopa), so the
domestic league is worked out from the club's next matches, and results are merged from every
competition the club plays in this season (league, domestic cups, continental cups). Nothing is
made up: box-score figures appear only for matches where ESPN publishes them.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import logging
import re
from typing import Any, Dict, List, Optional, Tuple

from backend.services.live_scoreboard import (
    ESPN_SITE_BASE,
    _cache_get,
    _cache_set,
    _resolve_espn_team,
    _session,
    _slugify,
    fetch_match_scorecard_detail,
)

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 10 * 60
MAX_COMPETITIONS = 8
BOX_SCORE_MATCHES = 5

# Domestic league codes look like "eng.1", "arg.1", "ind.1" (country + tier).
DOMESTIC_LEAGUE = re.compile(r"^[a-z]{3}\.\d$")

# Domestic cups and continental competitions worth checking for a club from each country.
DOMESTIC_CUPS = {
    "eng": ["eng.fa", "eng.league_cup"],
    "esp": ["esp.copa_del_rey"],
    "ger": ["ger.dfb_pokal"],
    "ita": ["ita.coppa_italia"],
    "fra": ["fra.coupe_de_france"],
    "por": ["por.taca.portugal"],
    "ned": ["ned.cup"],
    "sco": ["sco.tennents"],
}
UEFA_COUNTRIES = {"eng", "esp", "ger", "ita", "fra", "por", "ned", "bel", "tur", "sco", "aut", "sui", "gre", "den", "nor", "swe", "cze", "ukr", "rus", "cro", "srb", "pol"}
UEFA_CUPS = ["uefa.champions", "uefa.europa", "uefa.europa.conf"]
CONMEBOL_COUNTRIES = {"arg", "bra", "uru", "chi", "col", "par", "per", "ecu", "bol", "ven"}
CONMEBOL_CUPS = ["conmebol.libertadores", "conmebol.sudamericana"]

POSITION_ORDER = {"G": 0, "D": 1, "M": 2, "F": 3}
POSITION_NAMES = {"G": "Goalkeeper", "D": "Defender", "M": "Midfielder", "F": "Forward"}


class TeamNotFound(Exception):
    """The slug does not match any ESPN team."""


class TeamDataUnavailable(Exception):
    """ESPN could not be reached for this team."""


def _get_json(path: str, params: Optional[Dict[str, str]] = None, ttl: int = CACHE_TTL_SECONDS) -> Optional[Dict[str, Any]]:
    """GET {ESPN_SITE_BASE}/{path} as JSON, cached; None on any failure."""
    key = f"team_profile:{path}:{sorted((params or {}).items())}"
    cached = _cache_get(key)
    if cached is not None:
        return cached
    try:
        resp = _session().get(f"{ESPN_SITE_BASE}/{path}", params=params, timeout=8.0)
        if resp.status_code != 200:
            return None
        data = resp.json()
    except Exception as exc:
        logger.debug("ESPN request failed for %s: %s", path, exc)
        return None
    _cache_set(key, data, ttl)
    return data


def _league_slug(obj: Any) -> str:
    return (obj.get("slug") or "") if isinstance(obj, dict) else ""


def _strip_season(name: str) -> str:
    """'2026-27 English Premier League' -> 'English Premier League'."""
    return re.sub(r"^\d{4}(-\d{2})?\s+", "", name or "").strip()


def _ordinal(n: int) -> str:
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def _score(competitor: Dict[str, Any]) -> Optional[int]:
    raw = competitor.get("score")
    value = raw.get("value") if isinstance(raw, dict) else raw
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return None


def _logo(team: Dict[str, Any]) -> str:
    logos = team.get("logos") or []
    if logos and isinstance(logos[0], dict):
        return logos[0].get("href") or ""
    return team.get("logo") or ""


def candidate_competitions(default_code: str, team_all: Dict[str, Any], upcoming_all: List[Dict[str, Any]]) -> Tuple[Optional[str], List[str]]:
    """(domestic league code or None, every competition code to read results from)."""
    seen: List[str] = []

    def add(code: str) -> None:
        if code and code != "all" and code not in seen:
            seen.append(code)

    add(default_code)
    add(_league_slug(team_all.get("defaultLeague")))
    for ev in team_all.get("nextEvent") or []:
        add(_league_slug(ev.get("league")))
    for ev in upcoming_all:
        add(_league_slug(ev.get("league")))

    domestic = next((c for c in seen if DOMESTIC_LEAGUE.match(c)), None)
    if domestic:
        country = domestic.split(".")[0]
        for code in DOMESTIC_CUPS.get(country, []):
            add(code)
        if country in UEFA_COUNTRIES:
            for code in UEFA_CUPS:
                add(code)
        if country in CONMEBOL_COUNTRIES:
            for code in CONMEBOL_CUPS:
                add(code)
    ordered = ([domestic] if domestic else []) + [c for c in seen if c != domestic]
    return domestic, ordered[:MAX_COMPETITIONS]


def _match_row(ev: Dict[str, Any], tid: str) -> Optional[Dict[str, Any]]:
    """One match from the club's point of view; None if the club is not in it."""
    comps = ev.get("competitions") or []
    if not comps:
        return None
    c0 = comps[0]
    competitors = c0.get("competitors") or []
    mine = next((c for c in competitors if str((c.get("team") or {}).get("id") or "") == tid), None)
    if mine is None:
        return None
    opp = next((c for c in competitors if c is not mine), {})
    opp_team = opp.get("team") or {}
    league = ev.get("league") or {}
    status = (c0.get("status") or {}).get("type") or {}
    state = status.get("state") or ""
    opp_name = opp_team.get("displayName") or opp_team.get("name") or "TBD"
    return {
        "id": str(ev.get("id") or c0.get("id") or ""),
        "date": ev.get("date") or c0.get("date") or "",
        "competition": league.get("shortName") or league.get("name") or _strip_season((ev.get("season") or {}).get("displayName") or ""),
        "competition_code": league.get("slug") or "",
        "venue": "H" if mine.get("homeAway") == "home" else "A",
        "neutral": bool(c0.get("neutralSite")),
        "stadium": (c0.get("venue") or {}).get("fullName") or "",
        "opponent": {"name": opp_name, "slug": _slugify(opp_name), "logo": _logo(opp_team)},
        "state": state,  # pre, in, post
        "status_detail": status.get("shortDetail") or status.get("detail") or "",
        "completed": bool(status.get("completed")) or state == "post",
        "goals_for": _score(mine),
        "goals_against": _score(opp),
    }


def _result_letter(row: Dict[str, Any]) -> str:
    gf, ga = row["goals_for"] or 0, row["goals_against"] or 0
    if gf > ga:
        return "W"
    if gf < ga:
        return "L"
    return "D"


BOX_SCORE_KEYS = {
    "possessionPct": "possession",
    "totalShots": "shots",
    "shotsOnTarget": "shots_on_target",
    "wonCorners": "corners",
    "foulsCommitted": "fouls",
    "yellowCards": "yellow_cards",
    "redCards": "red_cards",
}


def _box_score(row: Dict[str, Any]) -> Optional[Dict[str, float]]:
    """The club's figures (and shots conceded) from ESPN's box score, when published."""
    detail = fetch_match_scorecard_detail(row["id"], row["competition_code"] or "all")
    if not detail or not detail.get("team_stats"):
        return None
    side = "home" if row["venue"] == "H" else "away"
    other = "away" if side == "home" else "home"
    out: Dict[str, float] = {}
    for stat in detail["team_stats"]:
        name = BOX_SCORE_KEYS.get(stat.get("key"))
        if not name:
            continue
        try:
            out[name] = float(stat.get(side) or 0)
            if name == "shots":
                out["shots_conceded"] = float(stat.get(other) or 0)
        except (TypeError, ValueError):
            continue
    return out or None


def summarize(results: List[Dict[str, Any]]) -> Dict[str, Any]:
    """Played / W-D-L / goals / clean sheets over completed matches, plus the last five results."""
    wins = sum(1 for r in results if r["result"] == "W")
    draws = sum(1 for r in results if r["result"] == "D")
    losses = sum(1 for r in results if r["result"] == "L")
    return {
        "played": len(results),
        "wins": wins,
        "draws": draws,
        "losses": losses,
        "goals_for": sum(r["goals_for"] or 0 for r in results),
        "goals_against": sum(r["goals_against"] or 0 for r in results),
        "clean_sheets": sum(1 for r in results if (r["goals_against"] or 0) == 0),
        # Oldest to newest, so the most recent result is on the right.
        "form": [r["result"] for r in results[:5]][::-1],
    }


def average_stats(results: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    with_stats = [r["stats"] for r in results if r.get("stats")]
    if not with_stats:
        return None
    keys = sorted({k for s in with_stats for k in s})
    out: Dict[str, Any] = {"matches": len(with_stats)}
    for k in keys:
        vals = [s[k] for s in with_stats if k in s]
        out[k] = round(sum(vals) / len(vals), 1)
    return out


def _standing(team: Dict[str, Any], league_name: str) -> Optional[Dict[str, Any]]:
    items = ((team.get("record") or {}).get("items") or [])
    if not items:
        return None
    stats = {s.get("name"): s.get("value") for s in items[0].get("stats") or []}

    def num(name: str) -> Optional[int]:
        try:
            return int(float(stats[name]))
        except (KeyError, TypeError, ValueError):
            return None

    rank = num("rank")
    summary = team.get("standingSummary") or (f"{_ordinal(rank)} in {league_name}" if rank and league_name else "")
    return {
        "summary": summary,
        "rank": rank,
        "played": num("gamesPlayed"),
        "wins": num("wins"),
        "draws": num("ties"),
        "losses": num("losses"),
        "goals_for": num("pointsFor"),
        "goals_against": num("pointsAgainst"),
        "points": num("points"),
    }


def _squad(roster: Optional[Dict[str, Any]]) -> List[Dict[str, Any]]:
    players = []
    for a in (roster or {}).get("athletes") or []:
        aid = str(a.get("id") or "")
        name = a.get("displayName") or a.get("fullName") or ""
        if not aid or not name:
            continue
        pos = (a.get("position") or {}).get("abbreviation") or ""
        headshot = (a.get("headshot") or {}).get("href") if isinstance(a.get("headshot"), dict) else None
        players.append({
            "id": f"espn-{aid}-{_slugify(name)}",
            "name": name,
            "jersey": a.get("jersey") or "",
            "position": POSITION_NAMES.get(pos, (a.get("position") or {}).get("displayName") or ""),
            "age": a.get("age"),
            "nationality": a.get("citizenship") or "",
            "photo": headshot or "",
        })
    players.sort(key=lambda p: (
        POSITION_ORDER.get((p["position"] or "?")[0], 9),
        int(p["jersey"]) if str(p["jersey"]).isdigit() else 999,
        p["name"],
    ))
    return players


def get_team_profile(slug: str) -> Dict[str, Any]:
    """Everything the team page shows. Raises TeamNotFound or TeamDataUnavailable."""
    clean = (slug or "").strip().lower()
    cache_key = f"team_profile:v1:{clean}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    meta = _resolve_espn_team(clean)
    if not meta or not meta.get("id"):
        raise TeamNotFound(clean)
    tid = meta["id"]

    default_code = meta.get("league") or ""
    futures: Dict[str, Any] = {}
    with ThreadPoolExecutor(max_workers=12) as pool:

        def fetch(key: str, path: str, params: Optional[Dict[str, str]] = None) -> None:
            if key not in futures:
                futures[key] = pool.submit(_get_json, path, params)

        def fetch_competitions(codes: List[str], home: str) -> None:
            # Results from every competition; fixtures, league standing and squad from the main one.
            for code in codes:
                fetch(f"results:{code}", f"{code}/teams/{tid}/schedule")
            fetch(f"fixtures:{home}", f"{home}/teams/{tid}/schedule", {"fixture": "true"})
            fetch(f"team:{home}", f"{home}/teams/{tid}")
            fetch(f"roster:{home}", f"{home}/teams/{tid}/roster")

        fetch("team_all", f"all/teams/{tid}")
        fetch("upcoming_all", f"all/teams/{tid}/schedule", {"fixture": "true"})
        # Most clubs' default league is their domestic league: start on it straight away.
        if DOMESTIC_LEAGUE.match(default_code):
            early_domestic, early_codes = candidate_competitions(default_code, {}, [])
            fetch_competitions(early_codes, early_domestic or default_code)

        team_all = (futures["team_all"].result() or {}).get("team") or {}
        upcoming_all = (futures["upcoming_all"].result() or {}).get("events") or []
        domestic, codes = candidate_competitions(default_code, team_all, upcoming_all)
        home_code = domestic or (codes[0] if codes else "all")
        fetch_competitions(codes, home_code)
        answers = {k: f.result() for k, f in futures.items()}

    if not team_all and all(v is None for k, v in answers.items() if k != "team_all"):
        raise TeamDataUnavailable(clean)

    rows: Dict[str, Dict[str, Any]] = {}
    for code in codes:
        for ev in (answers.get(f"results:{code}") or {}).get("events") or []:
            row = _match_row(ev, tid)
            if row and row["id"]:
                rows[row["id"]] = row
    for ev in list(upcoming_all) + list((answers.get(f"fixtures:{home_code}") or {}).get("events") or []):
        row = _match_row(ev, tid)
        if row and row["id"] and row["id"] not in rows:
            rows[row["id"]] = row

    # The league's name as ESPN shows it on matches ("LALIGA", "Brazil Serie A").
    league_name = next((r["competition"] for r in rows.values() if r["competition_code"] == domestic and r["competition"]), "")
    if domestic and not league_name:
        league_name = _strip_season(((answers.get(f"results:{domestic}") or {}).get("season") or {}).get("displayName") or "")

    results = sorted(
        (r for r in rows.values() if r["completed"] and r["goals_for"] is not None and r["goals_against"] is not None),
        key=lambda r: r["date"],
        reverse=True,
    )
    for r in results:
        r["result"] = _result_letter(r)
        r["stats"] = None
    fixtures = sorted((r for r in rows.values() if not r["completed"]), key=lambda r: r["date"])
    for f in fixtures:
        f["live"] = f["state"] == "in"
        if not f["live"]:
            f["goals_for"] = f["goals_against"] = None

    # Box scores for the most recent matches only (one request each).
    recent = results[:BOX_SCORE_MATCHES]
    if recent:
        with ThreadPoolExecutor(max_workers=len(recent)) as pool:
            for r, stats in zip(recent, pool.map(_box_score, recent)):
                r["stats"] = stats

    team_detail = (answers.get(f"team:{home_code}") or {}).get("team") or {}
    info = team_detail or team_all
    competitions = []
    for r in results + fixtures:
        entry = {"code": r["competition_code"], "name": r["competition"]}
        if entry["name"] and entry not in competitions:
            competitions.append(entry)

    profile = {
        "team": {
            "id": tid,
            "slug": clean,
            "name": info.get("displayName") or meta.get("name") or clean.replace("-", " ").title(),
            "short_name": info.get("shortDisplayName") or "",
            "abbreviation": info.get("abbreviation") or "",
            "logo": _logo(info) or _logo(team_all),
            "color": info.get("color") or "",
            "league": {"code": domestic, "name": league_name} if domestic else None,
            "standing": _standing(team_detail, league_name) if domestic else None,
        },
        "competitions": competitions,
        "summary": summarize(results),
        "results": results,
        "fixtures": fixtures[:10],
        "match_stats": average_stats(results),
        "squad": _squad(answers.get(f"roster:{home_code}")),
        "source": "ESPN",
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    if not results and not fixtures and not profile["squad"]:
        raise TeamDataUnavailable(clean)
    # Shorter cache while a match is being played.
    _cache_set(cache_key, profile, 60 if any(f["live"] for f in fixtures) else CACHE_TTL_SECONDS)
    return profile
