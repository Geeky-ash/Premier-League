"""Opposition profiles across leagues: the Premier League (opposition_conceded.json, with shots and
corners) plus every other domestic league in opposition_leagues.json.

Both files are built offline (clean_pipeline and data_ingestion.fetch_world_opposition); this module
only reads them, so requests never touch the network.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any, Dict, List, Optional

PREMIER_LEAGUE = "GB1"


def _ascii_slug(name: str) -> str:
    plain = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode("ascii")
    return re.sub(r"[^a-z0-9]+", "-", plain.lower().replace("&", "and")).strip("-")


def _pl_block(pl: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    if not pl:
        return None
    first = next(iter(pl.values()))
    return {
        "code": PREMIER_LEAGUE,
        "name": "Premier League",
        "country": "England",
        "season": first.get("season", ""),
        "matches": sum(int(p.get("matches", 0)) for p in pl.values()) // 2,
        "has_shots": any(p.get("shots_conceded_per_game") is not None for p in pl.values()),
        "clubs": pl,
    }


def all_leagues(pl: Dict[str, Any], others: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Every league block, Premier League first, the rest in the builder's order."""
    blocks = []
    pl_block = _pl_block(pl)
    if pl_block:
        blocks.append(pl_block)
    for code, block in (others.get("leagues") or {}).items():
        if code != PREMIER_LEAGUE and block.get("clubs"):
            blocks.append({**block, "has_shots": False})
    return blocks


def league_index(pl: Dict[str, Any], others: Dict[str, Any]) -> List[Dict[str, Any]]:
    """The league picker: each league with its clubs (name + the slug for the live ESPN team page)."""
    out = []
    for block in all_leagues(pl, others):
        clubs = [
            {"name": name, "espn_slug": prof.get("espn_slug") if block["code"] != PREMIER_LEAGUE else _ascii_slug(name)}
            for name, prof in sorted(block["clubs"].items(), key=lambda kv: kv[0].lower())
        ]
        out.append({
            "code": block["code"],
            "name": block["name"],
            "country": block.get("country", ""),
            "season": block.get("season", ""),
            "matches": block.get("matches", 0),
            "has_shots": block["has_shots"],
            "clubs": clubs,
        })
    return out


def find_league(pl: Dict[str, Any], others: Dict[str, Any], code: str) -> Optional[Dict[str, Any]]:
    wanted = (code or PREMIER_LEAGUE).strip().upper()
    return next((b for b in all_leagues(pl, others) if b["code"] == wanted), None)


def find_club(block: Dict[str, Any], club: str, canonical=None) -> Optional[Dict[str, Any]]:
    """Exact name, then accent/punctuation-insensitive, then the caller's canonicaliser (PL aliases)."""
    clubs = block["clubs"]
    if club in clubs:
        return clubs[club]
    wanted = _ascii_slug(club)
    for name, prof in clubs.items():
        if _ascii_slug(name) == wanted:
            return prof
    if canonical:
        key = canonical(club)
        for name, prof in clubs.items():
            if canonical(name) == key:
                return prof
    return None


def league_summary(block: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "code": block["code"],
        "name": block["name"],
        "country": block.get("country", ""),
        "clubs": len(block["clubs"]),
        "has_shots": block["has_shots"],
    }
