"""Personalised headlines for a signed-in user's favourite team and players.

Each subject (a club or a player) is looked up with a Google News RSS search, which covers every
club and player rather than only the handful the general feeds mention. Results are cached per
subject for 15 minutes so a page refresh, or many fans of the same club, cost one upstream request.
If the search fails, the general live feed is filtered for the subject instead.
"""

import asyncio
import email.utils
import logging
import re
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote_plus
import xml.etree.ElementTree as ET

import httpx

from backend.services.live_news import calculate_relative_timestamp, clean_html, get_live_football_news

logger = logging.getLogger(__name__)

CACHE_TTL_SECONDS = 15 * 60
MAX_CACHE_ENTRIES = 300
GOOGLE_NEWS_SEARCH = "https://news.google.com/rss/search?q={query}&hl=en-GB&gl=GB&ceid=GB:en"
USER_AGENT = "PlayerStatsAnalytics/2.6 (ProfileNews)"

_cache: Dict[str, Tuple[float, List[Dict[str, Any]]]] = {}


def _search_query(subject: str) -> str:
    # Quoting keeps multi-word names together; "football" keeps clubs named after towns on topic.
    return f'"{subject}" football'


# Names headlines use for clubs. Clubs not listed are matched by their full name only, because a
# single word of a club name is often shared ("Manchester", "West", "Crystal").
CLUB_HEADLINE_ALIASES: Dict[str, List[str]] = {
    "Aston Villa": ["Villa"],
    "Brighton": ["Brighton"],
    "Crystal Palace": ["Palace"],
    "Leeds United": ["Leeds"],
    "Manchester City": ["Man City"],
    "Manchester United": ["Man Utd", "Man United"],
    "Newcastle United": ["Newcastle"],
    "Nottingham Forest": ["Forest"],
    "Tottenham Hotspur": ["Tottenham", "Spurs"],
    "West Ham United": ["West Ham"],
    "Wolverhampton Wanderers": ["Wolves"],
}


def headline_keywords(subject: str, kind: str) -> List[str]:
    """Words whose presence in a headline shows it is about the subject."""
    if kind == "player":
        words = subject.split()
        # Headlines usually name players by surname ("Saka scores twice").
        return [subject, words[-1]] if len(words) > 1 else [subject]
    return [subject] + CLUB_HEADLINE_ALIASES.get(subject, [])


def rank_by_headline(items: List[Dict[str, Any]], keywords: List[str], limit: int) -> List[Dict[str, Any]]:
    """Headlines naming the subject first (newest first within each group), then the rest."""
    def named(item: Dict[str, Any]) -> bool:
        return any(_mentions(item["headline"], k) for k in keywords)
    return ([i for i in items if named(i)] + [i for i in items if not named(i)])[:limit]


def _split_source(title: str, source: str) -> str:
    """Google News titles end in " - <Source>"; drop it, as the source is shown separately."""
    suffix = f" - {source}" if source else ""
    if suffix and title.endswith(suffix):
        return title[: -len(suffix)].strip()
    return title


def _published_ts(pub_date: str) -> float:
    parsed = email.utils.parsedate_tz(pub_date or "")
    return float(email.utils.mktime_tz(parsed)) if parsed else 0.0


def parse_google_news(xml_bytes: bytes, limit: int) -> List[Dict[str, Any]]:
    """Turns a Google News RSS document into news items, newest first, without duplicate headlines."""
    root = ET.fromstring(xml_bytes)
    channel = root.find("channel")
    raw_items = channel.findall("item") if channel is not None else []
    items: List[Dict[str, Any]] = []
    seen = set()
    for item in raw_items:
        source = clean_html(item.findtext("source") or "")
        title = _split_source(clean_html(item.findtext("title") or ""), source)
        link = (item.findtext("link") or "").strip()
        if len(title) < 8 or not link.startswith(("https://", "http://")):
            continue
        key = re.sub(r"[^a-z0-9]", "", title.lower())[:60]
        if key in seen:
            continue
        seen.add(key)
        pub_date = item.findtext("pubDate") or ""
        items.append({
            "headline": title,
            "link": link,
            "source": source or "Google News",
            "pub_date": pub_date,
            "timestamp": calculate_relative_timestamp(pub_date),
            "_ts": _published_ts(pub_date),
        })
    items.sort(key=lambda i: i["_ts"], reverse=True)
    for i in items:
        i.pop("_ts", None)
    return items[:limit]


async def _fetch_subject(client: httpx.AsyncClient, subject: str, kind: str, limit: int) -> Optional[List[Dict[str, Any]]]:
    """Live search results for one subject, or None if the search failed."""
    url = GOOGLE_NEWS_SEARCH.format(query=quote_plus(_search_query(subject)))
    try:
        resp = await client.get(url, headers={"User-Agent": USER_AGENT})
        if resp.status_code != 200:
            logger.warning("News search for %s returned HTTP %s", subject, resp.status_code)
            return None
        # Fetch extra so the ranking has headlines naming the subject to choose from.
        items = parse_google_news(resp.content, limit * 4)
        return rank_by_headline(items, headline_keywords(subject, kind), limit)
    except Exception as exc:  # network errors and malformed XML both fall back
        logger.warning("News search for %s failed: %s", subject, exc)
        return None


def _mentions(text: str, subject: str) -> bool:
    return re.search(rf"\b{re.escape(subject.lower())}\b", text.lower()) is not None


async def _fallback_items(subject: str, limit: int) -> List[Dict[str, Any]]:
    """Headlines from the general live feed that mention the subject."""
    general = await get_live_football_news()
    out = []
    for n in general:
        if _mentions(f"{n.get('headline', '')} {n.get('summary', '')} {n.get('club', '')}", subject):
            out.append({
                "headline": n["headline"],
                "link": n.get("link") or "",
                "source": n.get("source", ""),
                "pub_date": n.get("pub_date", ""),
                "timestamp": n.get("timestamp", ""),
            })
    return out[:limit]


async def news_for_subject(client: httpx.AsyncClient, subject: str, kind: str, limit: int) -> Dict[str, Any]:
    cache_key = f"{kind}:{subject.lower()}:{limit}"
    now = time.time()
    hit = _cache.get(cache_key)
    if hit and now - hit[0] < CACHE_TTL_SECONDS:
        return {"name": subject, "items": hit[1], "source": "live"}
    items = await _fetch_subject(client, subject, kind, limit)
    if items is None:
        return {"name": subject, "items": await _fallback_items(subject, limit), "source": "fallback"}
    if len(_cache) >= MAX_CACHE_ENTRIES:
        oldest = min(_cache, key=lambda k: _cache[k][0])
        _cache.pop(oldest, None)
    _cache[cache_key] = (now, items)
    return {"name": subject, "items": items, "source": "live"}


async def get_profile_news(team: str, players: List[str], team_limit: int = 8, player_limit: int = 4) -> Dict[str, Any]:
    """News for the favourite team and each favourite player, fetched in parallel."""
    async with httpx.AsyncClient(timeout=6.0, follow_redirects=True) as client:
        tasks = []
        if team:
            tasks.append(news_for_subject(client, team, "team", team_limit))
        tasks.extend(news_for_subject(client, p, "player", player_limit) for p in players)
        results = await asyncio.gather(*tasks)
    team_news = results[0] if team else None
    return {"team": team_news, "players": list(results[1:] if team else results)}


def clear_cache() -> None:
    _cache.clear()
