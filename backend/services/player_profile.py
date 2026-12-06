"""Real player pages for any footballer ESPN covers.

Only what ESPN publishes is shown: bio, season statistics per competition (starts, goals,
assists, shots, shots on goal, fouls, cards, offsides) and the season's match log for each
club competition. ESPN does not publish minutes, ratings, tackles or dribbles for most
leagues, so none are shown or estimated.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import logging
import re
from typing import Any, Dict, List, Optional

from backend.services.espn_client import get_json
from backend.services.live_scoreboard import ESPN_COMMON_BASE, _cache_get, _cache_set, _slugify, search_espn_players_and_teams
from backend.services.world_leaderboards import _curated_photo

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 15 * 60
MAX_COMPETITIONS = 6

# ESPN stat name -> our field name
STAT_FIELDS = {
    "starts": "starts",
    "appearances": "appearances",
    "totalGoals": "goals",
    "goalAssists": "assists",
    "totalShots": "shots",
    "shotsOnTarget": "shots_on_target",
    "foulsCommitted": "fouls_committed",
    "foulsSuffered": "fouls_suffered",
    "yellowCards": "yellow_cards",
    "redCards": "red_cards",
    "offsides": "offsides",
    "saves": "saves",
    "goalsConceded": "goals_conceded",
}
TOTAL_FIELDS = ["appearances", "starts", "goals", "assists", "shots", "shots_on_target", "fouls_committed", "fouls_suffered", "yellow_cards", "red_cards", "offsides"]


class PlayerNotFound(Exception):
    """No ESPN player matches this id or name."""


class PlayerDataUnavailable(Exception):
    """ESPN could not be reached for this player."""


def _athlete_url(aid: str, path: str = "") -> str:
    return f"{ESPN_COMMON_BASE}/sports/soccer/athletes/{aid}{('/' + path) if path else ''}"


def resolve_athlete_id(player_id: str) -> Optional[str]:
    """ESPN athlete id from 'espn-231050-raphinha', or by searching the name in a dataset slug."""
    raw = (player_id or "").strip().lower()
    m = re.match(r"^espn-(\d+)(?:-|$)", raw)
    if m:
        return m.group(1)
    if not raw:
        return None
    from backend.services.global_football import PLAYER_ALIASES

    query = PLAYER_ALIASES.get(raw.replace("-", " "), raw).replace("-", " ")
    try:
        hits = search_espn_players_and_teams(query, limit=5).get("players") or []
    except Exception as exc:
        logger.debug("ESPN player search failed for %s: %s", raw, exc)
        return None
    wanted = _slugify(query)
    exact = next((h for h in hits if _slugify(h.get("name") or "") == wanted and h.get("espn_id")), None)
    best = exact or next((h for h in hits if h.get("espn_id")), None)
    return str(best["espn_id"]) if best else None


def _int(value: Any) -> Optional[int]:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return None


def parse_season(overview: Dict[str, Any]) -> Dict[str, Any]:
    """Season statistics per competition, plus totals over the club and international games."""
    block = overview.get("statistics") or {}
    names = block.get("names") or []
    competitions = []
    for split in block.get("splits") or []:
        row: Dict[str, Any] = {"name": split.get("displayName") or ""}
        for name, value in zip(names, split.get("stats") or []):
            field = STAT_FIELDS.get(name)
            if field:
                row[field] = _int(value)
        competitions.append(row)
    totals = {f: sum((c.get(f) or 0) for c in competitions) for f in TOTAL_FIELDS if any(f in c for c in competitions)}
    return {"competitions": competitions, "totals": totals}


def parse_game_log(payload: Optional[Dict[str, Any]], started_by_event: Dict[str, Optional[bool]]) -> List[Dict[str, Any]]:
    """Matches from one ESPN game log answer, from the player's team's point of view."""
    if not payload:
        return []
    names = payload.get("names") or []
    stats_by_event: Dict[str, List[str]] = {}
    for season_type in payload.get("seasonTypes") or []:
        for cat in season_type.get("categories") or []:
            for ev in cat.get("events") or []:
                stats_by_event[str(ev.get("eventId"))] = ev.get("stats") or []
    events = payload.get("events") or {}
    rows = []
    for eid, ev in (events.items() if isinstance(events, dict) else ((str(e.get("id")), e) for e in events)):
        eid = str(ev.get("id") or eid)
        home = ev.get("atVs") != "@"
        hs, as_ = _int(ev.get("homeTeamScore")), _int(ev.get("awayTeamScore"))
        gf, ga = (hs, as_) if home else (as_, hs)
        result = (ev.get("gameResult") or "")[:1].upper()
        if result not in ("W", "D", "L") and gf is not None and ga is not None:
            result = "W" if gf > ga else "L" if gf < ga else "D"
        opp = ev.get("opponent") or {}
        opp_name = opp.get("displayName") or "Opponent"
        row: Dict[str, Any] = {
            "id": eid,
            "date": ev.get("gameDate") or "",
            "competition": ev.get("leagueShortName") or ev.get("leagueName") or "",
            "venue": "H" if home else "A",
            "opponent": {"name": opp_name, "slug": _slugify(opp_name), "logo": opp.get("logo") or ""},
            "goals_for": gf,
            "goals_against": ga,
            "result": result if result in ("W", "D", "L") else "",
            "started": started_by_event.get(eid),
        }
        for name, value in zip(names, stats_by_event.get(eid, [])):
            field = STAT_FIELDS.get(name)
            if field:
                row[field] = _int(value)
        rows.append(row)
    return rows


def get_player_profile(player_id: str) -> Dict[str, Any]:
    """Everything the player page shows. Raises PlayerNotFound or PlayerDataUnavailable."""
    aid = resolve_athlete_id(player_id)
    if not aid:
        raise PlayerNotFound(player_id)
    cache_key = f"player_profile:v1:{aid}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    with ThreadPoolExecutor(max_workers=3) as pool:
        f_bio = pool.submit(get_json, _athlete_url(aid), None, CACHE_TTL_SECONDS)
        f_overview = pool.submit(get_json, _athlete_url(aid, "overview"), None, CACHE_TTL_SECONDS)
        f_log = pool.submit(get_json, _athlete_url(aid, "gamelog"), None, CACHE_TTL_SECONDS)
        bio_raw, overview, default_log = f_bio.result(), f_overview.result() or {}, f_log.result()

    athlete = (bio_raw or {}).get("athlete") or {}
    if not athlete:
        if bio_raw is None:
            raise PlayerDataUnavailable(player_id)
        raise PlayerNotFound(player_id)

    # Start/sub flags are only in the overview's recent games.
    started_by_event: Dict[str, Optional[bool]] = {}
    recent = (overview.get("gameLog") or {})
    recent_names = ((recent.get("statistics") or [{}])[0]).get("names") or []
    for ev in ((recent.get("statistics") or [{}])[0]).get("events") or []:
        stats = dict(zip(recent_names, ev.get("stats") or []))
        appearance = str(stats.get("appearances") or "").lower()
        started_by_event[str(ev.get("eventId"))] = True if appearance.startswith("start") else False if appearance.startswith("sub") else None

    # The default game log is one competition; fetch this season's others (club competitions).
    filters = {f.get("name"): f for f in (default_log or {}).get("filters") or []}
    season = (filters.get("season") or {}).get("value")
    league_filter = filters.get("league") or {}
    default_league = league_filter.get("value")
    other_leagues = [o.get("value") for o in league_filter.get("options") or [] if o.get("value") and o.get("value") != default_league]
    logs = [default_log]
    if other_leagues:
        with ThreadPoolExecutor(max_workers=min(4, len(other_leagues))) as pool:
            logs += list(pool.map(
                lambda lg: get_json(_athlete_url(aid, "gamelog"), {"league": lg, **({"season": str(season)} if season else {})}, CACHE_TTL_SECONDS),
                other_leagues[: MAX_COMPETITIONS - 1],
            ))

    matches: Dict[str, Dict[str, Any]] = {}
    for log in logs:
        for row in parse_game_log(log, started_by_event):
            matches.setdefault(row["id"], row)
    match_list = sorted(matches.values(), key=lambda r: r["date"], reverse=True)

    team = athlete.get("team") or {}
    team_name = team.get("displayName") or ""
    team_logos = team.get("logos") or []
    position = athlete.get("position") or {}
    flag = athlete.get("flag") or {}
    headshot = athlete.get("headshot") or {}
    name = athlete.get("displayName") or athlete.get("fullName") or ""

    profile = {
        "player": {
            "id": f"espn-{aid}-{_slugify(name)}",
            "espn_id": aid,
            "name": name,
            "position": position.get("displayName") or position.get("name") or "",
            "jersey": athlete.get("jersey") or "",
            "age": athlete.get("age"),
            "date_of_birth": athlete.get("displayDOB") or "",
            "height": athlete.get("displayHeight") or "",
            "weight": athlete.get("displayWeight") or "",
            "nationality": athlete.get("citizenship") or (flag.get("alt") if isinstance(flag, dict) else "") or "",
            "flag": flag.get("href") if isinstance(flag, dict) else "",
            "photo": (headshot.get("href") if isinstance(headshot, dict) else "") or _curated_photo(name),
            "team": {"name": team_name, "slug": _slugify(team_name), "logo": team_logos[0].get("href") if team_logos else ""} if team_name else None,
        },
        "season": parse_season(overview),
        "matches": match_list,
        "source": "ESPN",
        "updated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
    }
    _cache_set(cache_key, profile, CACHE_TTL_SECONDS)
    return profile
