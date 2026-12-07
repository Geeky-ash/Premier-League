"""Opposition (defensive) profiles for every domestic league in transfermarkt-datasets.

The Premier League keeps its own file (opposition_conceded.json, built by clean_pipeline with
football-data.co.uk shots and corners). This module builds the same profile for the other 30
domestic leagues the source covers and writes them to data/processed/opposition_leagues.json:

    {"generated_at": ..., "source": ..., "leagues": {"ES1": {code, name, country, espn_league,
     season, matches, clubs: {"Barcelona": {...profile..., "espn_slug": "barcelona"}}}}}

- Season: each league's latest season with at least 80% of the matches of its fullest recent
  season, so a league that has only just started (calendar-year leagues in spring) shows its
  last complete season instead of a handful of games.
- Club names: Transfermarkt uses long legal names ("Sport Club Corinthians Paulista"). Where ESPN
  publishes that season's standings, each club is matched to its ESPN name ("Corinthians"), which
  also links the club to its live team page. Otherwise common legal words are trimmed.
- Goals and assists come from goal events (scorer, assister, scoring club), which the source has
  for every league; own goals are reported separately, as for the Premier League.
- Network failures never crash: the previous file is kept and returned.

Run: python -m data_ingestion.fetch_world_opposition
"""

from __future__ import annotations

from datetime import datetime, timezone
from difflib import SequenceMatcher
import json
import logging
from pathlib import Path
import re
import unicodedata
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
import requests

from data_ingestion.fetch_real_players import SOURCE_NAME, _download_csv, club_display_name
from data_ingestion.real_player_features import build_opposition_profiles

logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parent.parent
OUTPUT_PATH = PROJECT_ROOT / "data" / "processed" / "opposition_leagues.json"

ESPN_STANDINGS = "https://site.api.espn.com/apis/v2/sports/soccer/{league}/standings"

# Transfermarkt competition id -> (display name, ESPN league code or None when ESPN has no standings).
LEAGUES: Dict[str, Tuple[str, Optional[str]]] = {
    "ES1": ("LaLiga", "esp.1"),
    "L1": ("Bundesliga", "ger.1"),
    "IT1": ("Serie A", "ita.1"),
    "FR1": ("Ligue 1", "fra.1"),
    "NL1": ("Eredivisie", "ned.1"),
    "PO1": ("Liga Portugal", "por.1"),
    "SC1": ("Scottish Premiership", "sco.1"),
    "BE1": ("Belgian Pro League", "bel.1"),
    "TR1": ("Süper Lig", "tur.1"),
    "A1": ("Austrian Bundesliga", "aut.1"),
    "C1": ("Swiss Super League", None),
    "DK1": ("Danish Superliga", "den.1"),
    "GR1": ("Greek Super League", "gre.1"),
    "NO1": ("Eliteserien", "nor.1"),
    "SE1": ("Allsvenskan", "swe.1"),
    "PL1": ("Ekstraklasa", None),
    "TS1": ("Czech First League", None),
    "KR1": ("Croatian HNL", None),
    "SER1": ("Serbian SuperLiga", None),
    "RO1": ("Romanian SuperLiga", None),
    "UKR1": ("Ukrainian Premier League", None),
    "RU1": ("Russian Premier League", "rus.1"),
    "SA1": ("Saudi Pro League", "ksa.1"),
    "BRA1": ("Brasileirão Série A", "bra.1"),
    "ARG1": ("Argentine Primera (Apertura)", "arg.1"),
    "MEX1": ("Liga MX (Clausura)", "mex.1"),
    "MLS1": ("MLS", "usa.1"),
    "JAP1": ("J1 League", "jpn.1"),
    "RSK1": ("K League 1", None),
    "AUS1": ("A-League Men", "aus.1"),
}

COMPLETE_SHARE = 0.8  # a season counts as complete with >= 80% of the fullest recent season's games
MIN_CLUB_MATCHES = 5
MATCH_THRESHOLD = 0.6

# Transfermarkt names the fuzzy match can't pair (or that read badly), mapped to ESPN's name where
# ESPN has the league, otherwise to the name fans use.
NAME_OVERRIDES: Dict[str, str] = {
    "1.FC Köln": "FC Cologne",
    "Inter Milan": "Internazionale",
    "Stade Brestois 29": "Brest",
    "Aarhus GF": "AGF",
    "Fußballclub Red Bull Salzburg": "RB Salzburg",
    "Athlitiki Enosi Kifisias": "Kifisia",
    "Athlitiki Enosi Konstantinoupoleos": "AEK Athens",
    "Athlitiki Enosi Larisas": "Larissa FC",
    "Olympiakos Syndesmos Filathlon Peiraios": "Olympiacos",
    "Omilos Filathlon Irakliou FC": "OFI Crete",
    "Panthessalonikios Athlitikos Omilos Konstantinoupoliton": "PAOK",
    "Volou Neos Podosferikos Syllogos": "Volos NFC",
    "Fotballklubben Bodø/Glimt": "Bodo/Glimt",
    "Tromsø Idrettslag": "Tromso",
    "Vålerengens Idrettsforening": "Vålerenga",
    "Allmänna Idrottsklubben": "AIK",
    "Göteborgs Atlet- och Idrottssällskap": "GAIS",
    "Idrottsföreningen Kamraterna Göteborg": "IFK Göteborg",
    "Mjällby Almänna Idrottsförening": "Mjällby AIF",
    'Футбольный клуб "Локомотив" Москва': "Lokomotiv Moscow",
    "Sport Club do Recife": "Sport",
    "Asociación Atlética Estudiantes": "Estudiantes de Río Cuarto",
    "Club Atlético Belgrano": "Belgrano (Córdoba)",
    "Club Atlético Sarmiento": "Sarmiento (Junín)",
    "Club Atlético Talleres": "Talleres (Córdoba)",
    "Club Atlético Unión": "Unión (Santa Fe)",
    "Los Angeles Football Club": "LAFC",
    # Leagues without ESPN standings.
    "BSC Young Boys": "Young Boys",
    "FC Basel 1893": "Basel",
    "FC St. Gallen 1879": "St. Gallen",
    "Football Club Lausanne-Sport": "Lausanne-Sport",
    "Grasshopper Club Zurich": "Grasshoppers",
    "GKS GieKSa Katowice Spółka Akcyjna": "GKS Katowice",
    "Morski Związkowy Klub Sportowy Arka Gdynia Spółka Akcyjna": "Arka Gdynia",
    "Motor Lublin Spółka Akcyjna": "Motor Lublin",
    "Termalica Bruk-Bet Nieciecza Klub Sportowy": "Bruk-Bet Termalica",
    "AC Sparta Prague": "Sparta Prague",
    "Bohemians Praha 1905, a.s.": "Bohemians 1905",
    "FC Baník Ostrava a.s.": "Baník Ostrava",
    "SK Sigma Olomouc, a.s.": "Sigma Olomouc",
    "SK Slavia Prague": "Slavia Prague",
    "1.FC Slovacko": "Slovácko",
    "FK Dukla Prague": "Dukla Prague",
    "FK Jablonec": "Jablonec",
    "FK Mlada Boleslav": "Mladá Boleslav",
    "FK Pardubice": "Pardubice",
    "FK Teplice": "Teplice",
    "MFK Karvina": "Karviná",
    "GNK Dinamo Zagreb": "Dinamo Zagreb",
    "HNK Gorica": "Gorica",
    "HNK Hajduk Split": "Hajduk Split",
    "HNK Rijeka": "Rijeka",
    "HNK Vukovar 1991": "Vukovar 1991",
    "NK Istra 1961": "Istra 1961",
    "NK Lokomotiva Zagreb": "Lokomotiva Zagreb",
    "NK Osijek": "Osijek",
    "NK Varazdin": "Varaždin",
    "Slaven Belupo Koprivnica": "Slaven Belupo",
    "FK Cukaricki": "Čukarički",
    "FK IMT Belgrad": "IMT Belgrade",
    "FK Javor-Matis Ivanjica": "Javor Ivanjica",
    "FK Mladost Lucani": "Mladost Lučani",
    "FK Napredak Krusevac": "Napredak Kruševac",
    "FK Novi Pazar": "Novi Pazar",
    "FK Partizan Belgrade": "Partizan",
    "FK Radnicki 1923 Kragujevac": "Radnički Kragujevac",
    "FK Radnicki Nis": "Radnički Niš",
    "FK Radnik Surdulica": "Radnik Surdulica",
    "FK Spartak Subotica": "Spartak Subotica",
    "FK TSC Backa Topola": "TSC Bačka Topola",
    "FK Vojvodina Novi Sad": "Vojvodina",
    "FK Zeleznicar Pancevo": "Železničar Pančevo",
    "ACSC FC Arges": "FC Argeș",
    "AFC Unirea 04 Slobozia": "Unirea Slobozia",
    "FC Dinamo 1948": "Dinamo București",
    "FC Rapid 1923": "Rapid București",
    "FC Metaloglobus Bucharest": "Metaloglobus",
    "FCV Farul Constanta": "Farul Constanța",
    "FK Csikszereda Miercurea Ciuc": "Csíkszereda",
    "SC Otelul Galati": "Oțelul Galați",
    "Epicentr Kamyanets-Podilskyi": "Epitsentr",
    "FK Polissya Zhytomyr": "Polissya Zhytomyr",
    "NK Veres Rivne": "Veres Rivne",
    "TOV FK Metalist 1925 Kharkiv": "Metalist 1925",
    "Foundation Coorperation Hana Financial Group Inc. Football Club": "Daejeon Hana Citizen",
    "Football Club Seoul": "FC Seoul",
    "Football Club Anyang": "FC Anyang",
    "Football Club Pohang Steelers": "Pohang Steelers",
}

# Words that carry no identity in club names ("FC", "Clube", "Calcio"...), removed before matching.
_NOISE = {
    "fc", "cf", "afc", "sc", "ac", "as", "ss", "us", "cd", "ud", "rcd", "sd", "ca", "sv", "vfb", "vfl", "tsg",
    "fk", "sk", "nk", "hnk", "gnk", "if", "bk", "ff", "kv", "krc", "kaa", "rsc", "rc", "ogc", "losc", "aj", "sco",
    "club", "clube", "football", "foot", "ball", "futbol", "futebol", "soccer", "calcio", "sport", "sports",
    "esporte", "sociedade", "esportiva", "associacao", "associazione", "sportiva", "societa", "regatas",
    "de", "do", "da", "del", "di", "la", "le", "les", "the", "saudi", "spa", "s", "p", "a", "f", "e", "y",
}
# Legal words trimmed from display names when ESPN has no match.
_LEGAL_PATTERNS = [
    r"\bFootball Club\b", r"\bFutebol Clube\b", r"\bFoot-?Ball Club\b", r"\bSoccer Club\b", r"\bSport Club\b",
    r"\bSaudi Club\b", r"\bSports Club\b", r"\bS\.p\.A\.\b", r"\bFussballclub\b", r"\bFußballclub\b",
]


def _ascii(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")


def _tokens(name: str) -> List[str]:
    words = re.sub(r"[^a-z0-9]+", " ", _ascii(name).lower()).split()
    return [w for w in words if w not in _NOISE and not w.isdigit()]


def _similarity(a: str, b: str) -> float:
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return 0.0
    ja, jb = " ".join(ta), " ".join(tb)
    if ja == jb:
        return 1.0
    seq = SequenceMatcher(None, ja, jb).ratio()
    sa, sb = set(ta), set(tb)
    overlap = len(sa & sb) / min(len(sa), len(sb))
    # Prefix matches catch abbreviations: "Atletico-MG" vs "Atletico Mineiro", "Bodo/Glimt" vs "Bodo Glimt".
    prefix = 1.0 if (ja.startswith(jb) or jb.startswith(ja)) else 0.0
    return max(seq, 0.55 * seq + 0.45 * overlap, 0.9 * prefix)


def short_club_name(name: str) -> str:
    """Trims legal words from a Transfermarkt name: 'Al-Nassr Football Club' -> 'Al-Nassr'."""
    out = str(name or "").strip()
    for pat in _LEGAL_PATTERNS:
        out = re.sub(pat, "", out)
    out = re.sub(r"\s+", " ", out).strip(" -,")
    for suffix in (" FC", " AFC", " CF"):
        if out.endswith(suffix):
            out = out[: -len(suffix)].strip()
    if out.startswith("FC ") and len(out) > 6:
        out = out[3:]
    return out or str(name)


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", _ascii(name).lower().replace("&", "and")).strip("-")


def espn_standings_teams(league: str, season: int, timeout: float = 10.0) -> Dict[str, str]:
    """{club name: ESPN team id} from ESPN's standings for one season ({} when ESPN has none)."""
    try:
        resp = requests.get(ESPN_STANDINGS.format(league=league), params={"season": str(season)}, timeout=timeout)
        if resp.status_code != 200:
            return {}
        data = resp.json()
    except (requests.RequestException, ValueError) as exc:
        logger.warning("ESPN standings unavailable for %s %s: %s", league, season, exc)
        return {}
    teams: Dict[str, str] = {}
    for child in data.get("children") or []:
        for entry in (child.get("standings") or {}).get("entries") or []:
            team = entry.get("team") or {}
            if team.get("displayName") and team.get("id"):
                teams[team["displayName"]] = str(team["id"])
    return teams


def espn_team_slug(name: str, team_id: str) -> str:
    """'espn-83-barcelona': the team page resolves the id directly, with no name search."""
    return f"espn-{team_id}-{slugify(name)}"


def match_names(tm_names: List[str], espn_names: List[str]) -> Dict[str, str]:
    """One-to-one best matches from Transfermarkt names to ESPN names: NAME_OVERRIDES first,
    then the most similar remaining pairs above MATCH_THRESHOLD."""
    out: Dict[str, str] = {}
    used = set()
    for t in tm_names:
        target = NAME_OVERRIDES.get(t)
        if target in espn_names and target not in used:
            out[t] = target
            used.add(target)
    pairs = sorted(
        ((_similarity(t, e), t, e) for t in tm_names if t not in out for e in espn_names if e not in used),
        key=lambda x: (-x[0], x[1], x[2]),
    )
    for score, t, e in pairs:
        if score < MATCH_THRESHOLD:
            break
        if t in out or e in used:
            continue
        out[t] = e
        used.add(e)
    return out


def choose_season(games: pd.DataFrame) -> Optional[int]:
    """Latest season with at least COMPLETE_SHARE of the fullest of the last three seasons' games."""
    counts = games.groupby("season").size().sort_index()
    if counts.empty:
        return None
    recent = counts.iloc[-3:]
    full = recent.max()
    for season in sorted(recent.index, reverse=True):
        if recent[season] >= COMPLETE_SHARE * full:
            return int(season)
    return int(recent.idxmax())


def season_label_from_dates(dates: pd.Series) -> str:
    """'2025/26' for a season spanning two years, '2025' for a calendar-year season."""
    d = pd.to_datetime(dates, errors="coerce").dropna()
    if d.empty:
        return ""
    y0, y1 = int(d.min().year), int(d.max().year)
    return str(y0) if y0 == y1 else f"{y0}/{str(y1)[-2:]}"


def goal_contributions(events: pd.DataFrame) -> pd.DataFrame:
    """Goals and assists per (game, player, club) from goal events. Own goals are left out, so
    they count as goals not credited to an opposing position.

    Goal events cover every league in the source; per-player appearances only cover 13 of them.
    """
    goals = events[(events["type"] == "Goals") & ~events["description"].fillna("").str.contains("Own-goal", case=False)]
    scored = goals[["game_id", "player_id", "club_id"]].assign(goals=1, assists=0)
    assisted = (
        goals.dropna(subset=["player_assist_id"])
        .assign(player_id=lambda d: d["player_assist_id"].astype(int))[["game_id", "player_id", "club_id"]]
        .assign(goals=0, assists=1)
    )
    both = pd.concat([scored, assisted], ignore_index=True).dropna(subset=["player_id", "club_id"])
    both = both.astype({"game_id": int, "player_id": int, "club_id": int})
    return (
        both.groupby(["game_id", "player_id", "club_id"], as_index=False)[["goals", "assists"]].sum()
        .rename(columns={"club_id": "player_club_id"})
    )


def _league_tables(games: pd.DataFrame, contributions: pd.DataFrame, players: pd.DataFrame) -> Dict[str, pd.DataFrame]:
    """The appearances/players shape build_opposition_profiles expects, for one league season."""
    apps = contributions.merge(
        games[["game_id", "season", "home_club_id", "away_club_id", "home_club_name", "away_club_name"]],
        on="game_id",
        how="inner",
    )
    is_home = apps["player_club_id"] == apps["home_club_id"]
    apps = apps.assign(
        club=np.where(is_home, apps["home_club_name"], apps["away_club_name"]),
        opponent=np.where(is_home, apps["away_club_name"], apps["home_club_name"]),
    )
    return {
        "games": games,
        "appearances": apps[["game_id", "season", "player_id", "club", "opponent", "goals", "assists"]],
        "players": players,
    }


def build_league(
    code: str,
    games_all: pd.DataFrame,
    contributions_all: pd.DataFrame,
    players_all: pd.DataFrame,
    espn_lookup=espn_standings_teams,
) -> Optional[Dict[str, Any]]:
    """One league's block of opposition_leagues.json, or None when the source has too little."""
    name, espn_league = LEAGUES[code]
    lg = games_all[games_all["competition_id"] == code].dropna(
        subset=["home_club_name", "away_club_name", "home_club_goals", "away_club_goals"]
    )
    season = choose_season(lg)
    if season is None:
        return None
    games = lg[lg["season"] == season].copy()

    # Display names: ESPN's for that season when available, else trimmed legal names.
    tm_names = sorted(set(games["home_club_name"]) | set(games["away_club_name"]))
    espn_map: Dict[str, str] = {}
    espn_ids: Dict[str, str] = {}
    if espn_league:
        # Calendar-year leagues are filed one year earlier on Transfermarkt than on ESPN.
        for espn_season in (season, season + 1):
            teams = espn_lookup(espn_league, espn_season)
            candidate = match_names(tm_names, list(teams))
            if len(candidate) > len(espn_map):
                espn_map, espn_ids = candidate, teams
    display = {t: espn_map.get(t) or NAME_OVERRIDES.get(t) or short_club_name(t) for t in tm_names}
    if len({club_display_name(d) for d in display.values()}) < len(display):  # never merge two clubs
        display = {t: t for t in tm_names}
    for col in ("home_club_name", "away_club_name"):
        games[col] = games[col].map(display)

    game_ids = set(games["game_id"].astype(int))
    contributions = contributions_all[contributions_all["game_id"].isin(game_ids)]
    tables = _league_tables(games, contributions, players_all)
    profiles = build_opposition_profiles(tables, season, None)

    label = season_label_from_dates(games["date"])
    photos = players_all.set_index("player_id")["image_url"]
    clubs: Dict[str, Any] = {}
    for club, prof in profiles.items():
        if prof["matches"] < MIN_CLUB_MATCHES:
            continue
        prof["season"] = label
        prof["source"] = SOURCE_NAME
        # build_opposition_profiles trims " FC" again, so look the club up the same way.
        tm_name = next((t for t, d in display.items() if club_display_name(d) == club), club)
        espn_name = espn_map.get(tm_name)
        prof["espn_slug"] = espn_team_slug(espn_name, espn_ids[espn_name]) if espn_name else None
        for p in prof["top_scorers_against"]:
            url = photos.get(p["player_id"])
            p["photo"] = url if isinstance(url, str) and url.startswith("https") and "/default." not in url else None
        clubs[club] = prof

    if len(clubs) < 4:
        return None
    return {
        "code": code,
        "name": name,
        "espn_league": espn_league,
        "season": label,
        "season_start": season,
        "matches": int(len(games)),
        "clubs_matched_to_espn": sum(1 for p in clubs.values() if p["espn_slug"]),
        "clubs": clubs,
    }


def download_source_tables() -> Tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """(competitions, league games, goal contributions, players) from transfermarkt-datasets."""
    comps = _download_csv("competitions")
    games = _download_csv("games")
    games = games[games["competition_id"].isin(LEAGUES)]
    events = _download_csv("game_events")
    events = events[events["game_id"].isin(set(games["game_id"].astype(int)))]
    contributions = goal_contributions(events)
    players = _download_csv("players")[["player_id", "name", "sub_position", "image_url"]]
    players = players[players["player_id"].isin(set(contributions["player_id"]))]
    return comps, games, contributions, players


def build_world_opposition(output_path: Path = OUTPUT_PATH) -> Dict[str, Any]:
    """Builds and writes every league; keeps (and returns) the previous file if the source is unreachable."""
    try:
        comps, games, contributions, players = download_source_tables()
    except Exception as exc:
        logger.error("transfermarkt-datasets unreachable, keeping the previous opposition_leagues.json: %s", exc)
        if output_path.exists():
            with open(output_path, "r", encoding="utf-8") as f:
                return json.load(f)
        return {"leagues": {}}

    countries = comps.set_index("competition_id")["country_name"].to_dict()
    leagues: Dict[str, Any] = {}
    for code in LEAGUES:
        try:
            block = build_league(code, games, contributions, players)
        except Exception as exc:  # one bad league must not lose the others
            logger.exception("Skipping %s: %s", code, exc)
            continue
        if block:
            block["country"] = _fix_country(countries.get(code, ""))
            leagues[code] = block
            logger.info(
                "%s %s: %d clubs, %d matches, %d linked to ESPN",
                code, block["season"], len(block["clubs"]), block["matches"], block["clubs_matched_to_espn"],
            )

    previous = None
    if output_path.exists():
        with open(output_path, "r", encoding="utf-8") as f:
            previous = json.load(f)
    if previous and len(leagues) < 0.8 * len(previous.get("leagues") or {}):
        logger.error(
            "Only %d leagues built (previously %d): keeping the previous file", len(leagues), len(previous["leagues"])
        )
        return previous
    if previous and previous.get("leagues") == json.loads(json.dumps(leagues, ensure_ascii=False)):
        logger.info("No change in any league: %s left as it is", output_path.name)
        return previous

    payload = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "source": SOURCE_NAME,
        "leagues": leagues,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    return payload


def _fix_country(name: str) -> str:
    return {"Korea, South": "South Korea"}.get(name, name)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    out = build_world_opposition()
    print(f"Wrote {len(out['leagues'])} leagues to {OUTPUT_PATH}")
