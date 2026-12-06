"""Goal alerts: tells signed-in users when their favourite team or favourite players score.

Every POLL_SECONDS the server reads ESPN's live scoreboard (all competitions) and, for each goal
in a live match by a user's favourite team or one of their favourite players, stores one
notification (shown under the bell in the site header) and, if the user chose it and email is
set up, emails them.

The list of users with alerts is kept in memory and only re-read from the database every few
hours or right after someone changes their favourites, so the free database can still sleep.
Set GOAL_ALERTS=0 to turn the poller off (the tests do).
"""

from datetime import datetime, timedelta, timezone
import logging
import os
import re
import threading
import time
from typing import Any, Dict, List, Optional

from backend.services.live_scoreboard import _fetch_espn_scoreboard_day, _slugify

logger = logging.getLogger(__name__)

POLL_SECONDS = 60
SUBSCRIBERS_REFRESH_SECONDS = 6 * 60 * 60
SCOREBOARD_TTL_SECONDS = 30

_lock = threading.Lock()
_subscribers: Optional[List[Dict[str, Any]]] = None
_subscribers_loaded_at = 0.0


def goal_alerts_enabled() -> bool:
    return os.environ.get("GOAL_ALERTS", "1").strip().lower() not in ("0", "false", "no", "off")


def invalidate_subscribers() -> None:
    """Call after favourites or alert settings change, or an account is deleted."""
    global _subscribers
    with _lock:
        _subscribers = None


def subscribers() -> List[Dict[str, Any]]:
    """Users with goal alerts on, from memory; re-read from the database when stale."""
    global _subscribers, _subscribers_loaded_at
    from backend.services.database import db_list_goal_alert_subscribers

    with _lock:
        fresh = _subscribers is not None and time.monotonic() - _subscribers_loaded_at < SUBSCRIBERS_REFRESH_SECONDS
        if fresh:
            return list(_subscribers or [])
    try:
        loaded = db_list_goal_alert_subscribers()
    except Exception as exc:
        logger.warning("Goal alerts: could not load subscribers: %s", exc)
        with _lock:
            return list(_subscribers or [])
    with _lock:
        _subscribers, _subscribers_loaded_at = loaded, time.monotonic()
    return list(loaded)


def _score_value(raw: Any) -> int:
    value = raw.get("value") if isinstance(raw, dict) else raw
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return 0


def live_goals(events: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Every goal so far in each live match, with the score just after it."""
    goals = []
    for ev in events:
        comp = (ev.get("competitions") or [{}])[0]
        if (((comp.get("status") or ev.get("status") or {}).get("type") or {}).get("state")) != "in":
            continue
        sides = {c.get("homeAway"): c for c in comp.get("competitors") or []}
        home, away = sides.get("home"), sides.get("away")
        if not home or not away:
            continue
        teams = {str((c.get("team") or {}).get("id") or ""): c.get("team") or {} for c in (home, away)}
        home_id = str((home.get("team") or {}).get("id") or "")
        home_name = (home.get("team") or {}).get("displayName") or "Home"
        away_name = (away.get("team") or {}).get("displayName") or "Away"
        league = ((ev.get("league") or {}).get("name")) or ""
        running = {"home": 0, "away": 0}
        for d in comp.get("details") or []:
            if not d.get("scoringPlay"):
                continue
            team_id = str((d.get("team") or {}).get("id") or "")
            side = "home" if team_id == home_id else "away"
            running[side] += 1
            scorer = (d.get("athletesInvolved") or [{}])[0]
            team = teams.get(team_id) or {}
            minute = (d.get("clock") or {}).get("displayValue") or ""
            scorer_name = scorer.get("displayName") or scorer.get("shortName") or ""
            goals.append({
                "match_id": str(ev.get("id") or ""),
                "league": league,
                "minute": minute,
                "scorer_id": str(scorer.get("id") or ""),
                "scorer_name": scorer_name,
                "team_id": team_id,
                "team_name": team.get("displayName") or (home_name if side == "home" else away_name),
                "own_goal": bool(d.get("ownGoal")),
                "penalty": bool(d.get("penaltyKick")),
                "home_name": home_name,
                "away_name": away_name,
                "home_score": running["home"],
                "away_score": running["away"],
                "key": f"goal:{ev.get('id')}:{team_id}:{minute}:{scorer.get('id') or _slugify(scorer_name)}",
            })
    return goals


def _player_espn_id(ref: Dict[str, Any]) -> str:
    m = re.match(r"^espn-(\d+)", str(ref.get("id") or "").lower())
    return m.group(1) if m else ""


def alerts_for(sub: Dict[str, Any], goal: Dict[str, Any]) -> Optional[Dict[str, str]]:
    """The notification for one user and one goal, or None if it isn't their team or player."""
    team_slug = _slugify(goal["team_name"])
    team_match = bool(sub.get("team")) and team_slug in {sub.get("team_slug") or "", _slugify(sub.get("team") or "")}
    player = None
    if not goal["own_goal"]:
        for ref in sub.get("players") or []:
            pid = _player_espn_id(ref)
            if (pid and pid == goal["scorer_id"]) or (_slugify(ref.get("name") or "") and _slugify(ref.get("name") or "") == _slugify(goal["scorer_name"])):
                player = ref
                break
    if not team_match and not player:
        return None
    scorer = goal["scorer_name"] or "Unknown scorer"
    detail = " (own goal)" if goal["own_goal"] else " (penalty)" if goal["penalty"] else ""
    score = f"{goal['home_name']} {goal['home_score']}–{goal['away_score']} {goal['away_name']}"
    if player:
        title = f"{scorer} scored for {goal['team_name']}"
        href = f"/player/espn-{goal['scorer_id']}-{_slugify(scorer)}" if goal["scorer_id"] else f"/team/{team_slug}"
    else:
        title = f"Goal for {goal['team_name']}"
        href = f"/team/{team_slug}"
    minute = f" {goal['minute']}" if goal["minute"] else ""
    body = f"{scorer}{detail}{minute} · {score}" + (f" · {goal['league']}" if goal["league"] else "")
    return {"title": title, "body": body, "href": href}


def _espn_days(now: datetime) -> List[str]:
    """ESPN files matches under US Eastern days; check that day and the UTC day."""
    days = {(now - timedelta(hours=5)).strftime("%Y%m%d"), now.strftime("%Y%m%d")}
    return sorted(days)


def poll_once(now: Optional[datetime] = None) -> int:
    """One pass: store (and email) any new goal notifications; returns how many were new."""
    subs = subscribers()
    if not subs:
        return 0
    events: Dict[str, Dict[str, Any]] = {}
    for day in _espn_days(now or datetime.now(timezone.utc)):
        for ev in _fetch_espn_scoreboard_day("all", day, SCOREBOARD_TTL_SECONDS):
            events[str(ev.get("id"))] = ev
    goals = live_goals(list(events.values()))
    if not goals:
        return 0

    from backend.services.database import db_add_notification
    from backend.services.mailer import email_configured, send_email

    new = 0
    for sub in subs:
        for goal in goals:
            note = alerts_for(sub, goal)
            if not note:
                continue
            try:
                added = db_add_notification(sub["email"], goal["key"], "goal", note["title"], note["body"], note["href"])
            except Exception as exc:
                logger.warning("Goal alerts: could not store a notification: %s", exc)
                continue
            if not added:
                continue
            new += 1
            if sub.get("mode") == "email" and email_configured():
                site = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
                link = f"\n\n{site}{note['href']}" if site else ""
                send_email(sub["email"], note["title"], f"{note['body']}{link}\n\nTurn these emails off on your profile page.")
    return new
