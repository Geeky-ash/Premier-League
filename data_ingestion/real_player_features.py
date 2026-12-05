"""Feature tables built from real Premier League player data (see fetch_real_players.py).

Everything here is derived from recorded matches. Nothing is sampled or estimated:
- player seasons: minutes, appearances, starts, goals, assists, cards, end-of-season market value
- per-match logs for the latest season (used by leaderboard filters and player dossiers)
- opposition profiles: what each club conceded, by the scorer's position and the opponent's formation
"""

import logging
from datetime import date
from typing import Any, Dict, List, Optional

import numpy as np
import pandas as pd

from data_ingestion.fetch_real_players import (
    POSITION_CODES,
    SOURCE_NAME,
    club_display_name,
    season_label,
)

logger = logging.getLogger(__name__)

FULL_SEASON_MINUTES = 38 * 90

# Transfermarkt sub-positions -> the pitch roles shown on the Opposition page.
SUB_POSITION_ROLES: Dict[str, str] = {
    "Centre-Forward": "ST",
    "Second Striker": "ST",
    "Left Winger": "LW",
    "Right Winger": "RW",
    "Attacking Midfield": "CAM",
    "Central Midfield": "CM",
    "Defensive Midfield": "CM",
    "Left Midfield": "LW",
    "Right Midfield": "RW",
    "Left-Back": "LB",
    "Right-Back": "RB",
    "Centre-Back": "CB",
    "Goalkeeper": "GK",
}
OPPOSITION_ROLES: List[str] = ["ST", "LW", "RW", "CAM", "CM", "LB", "RB", "CB"]


def _season_end_cutoff(season: int) -> pd.Timestamp:
    return pd.Timestamp(date(season + 1, 7, 1))


def _end_of_season_values(valuations: pd.DataFrame, seasons: List[int]) -> pd.DataFrame:
    """Latest market value recorded in the 12 months up to 1 July after each season."""
    vals = valuations.copy()
    vals["date"] = pd.to_datetime(vals["date"], errors="coerce")
    vals = vals.dropna(subset=["date", "market_value_in_eur"]).sort_values("date")
    rows = []
    for season in seasons:
        cutoff = _season_end_cutoff(season)
        window = vals[(vals["date"] < cutoff) & (vals["date"] >= cutoff - pd.Timedelta(days=365))]
        latest = window.groupby("player_id").tail(1)
        rows.append(
            pd.DataFrame(
                {
                    "player_id": latest["player_id"].values,
                    "season": season,
                    "market_value_eur_m": latest["market_value_in_eur"].values / 1e6,
                    "valuation_date": latest["date"].dt.strftime("%Y-%m-%d").values,
                }
            )
        )
    return pd.concat(rows, ignore_index=True) if rows else pd.DataFrame()


def build_player_seasons(tables: Dict[str, pd.DataFrame]) -> pd.DataFrame:
    """One row per player per Premier League season with real totals and end-of-season value.

    Players without a market value recorded in the 12 months before 1 July after the season,
    or without a known position, are left out.
    """
    apps = tables["appearances"].copy()
    players = tables["players"].copy()

    totals = (
        apps.groupby(["player_id", "season"])
        .agg(
            appearances=("game_id", "nunique"),
            starts=("started", "sum"),
            minutes_played=("minutes_played", "sum"),
            goals=("goals", "sum"),
            assists=("assists", "sum"),
            yellow_cards=("yellow_cards", "sum"),
            red_cards=("red_cards", "sum"),
        )
        .reset_index()
    )
    club_minutes = apps.groupby(["player_id", "season", "club"])["minutes_played"].sum().reset_index()
    main_club = (
        club_minutes.sort_values("minutes_played")
        .groupby(["player_id", "season"])
        .tail(1)[["player_id", "season", "club"]]
    )
    df = totals.merge(main_club, on=["player_id", "season"], how="left")
    df["club"] = df["club"].map(club_display_name)

    players["dob"] = pd.to_datetime(players["date_of_birth"], errors="coerce")
    players["position"] = players["position"].map(POSITION_CODES)
    df = df.merge(players[["player_id", "name", "dob", "position", "sub_position"]], on="player_id", how="left")

    values = _end_of_season_values(tables["valuations"], sorted(df["season"].unique().tolist()))
    df = df.merge(values, on=["player_id", "season"], how="left")

    mid_season = pd.to_datetime(df["season"].astype(int).map(lambda s: f"{s + 1}-01-01"))
    df["age"] = np.floor((mid_season - df["dob"]).dt.days / 365.25)

    before = len(df)
    df = df.dropna(subset=["name", "position", "age", "market_value_eur_m"])
    df = df[(df["minutes_played"] > 0) & (df["market_value_eur_m"] > 0)].copy()
    logger.info("Player seasons: kept %d of %d (dropped rows missing value/position/age)", len(df), before)

    int_cols = ["appearances", "starts", "minutes_played", "goals", "assists", "yellow_cards", "red_cards", "age"]
    df[int_cols] = df[int_cols].astype(int)
    df["sub_position"] = df["sub_position"].fillna("")
    df["season_label"] = df["season"].map(season_label)
    df["market_value_eur_m"] = df["market_value_eur_m"].round(2)

    mins = np.maximum(df["minutes_played"].values, 1)
    df["goals_per_90"] = np.round(df["goals"] * 90.0 / mins, 3)
    df["assists_per_90"] = np.round(df["assists"] * 90.0 / mins, 3)
    df["cards_per_90"] = np.round((df["yellow_cards"] + 2 * df["red_cards"]) * 90.0 / mins, 3)
    df["minutes_share"] = np.round(df["minutes_played"] / FULL_SEASON_MINUTES, 3)
    df["start_rate"] = np.round(df["starts"] / df["appearances"].clip(lower=1), 3)

    cols = [
        "player_id", "name", "club", "season", "season_label", "age", "position", "sub_position",
        "appearances", "starts", "minutes_played", "goals", "assists", "yellow_cards", "red_cards",
        "goals_per_90", "assists_per_90", "cards_per_90", "minutes_share", "start_rate",
        "market_value_eur_m", "valuation_date",
    ]
    return df[cols].sort_values(["season", "player_id"]).reset_index(drop=True)


def build_player_match_logs(tables: Dict[str, pd.DataFrame], season: int, player_ids: List[int]) -> Dict[str, List[Dict[str, Any]]]:
    """Real per-match Premier League logs for one season, keyed by player_id (as a string)."""
    apps = tables["appearances"]
    apps = apps[(apps["season"] == season) & (apps["player_id"].isin(player_ids))].copy()
    apps = apps.sort_values(["date", "game_id"])
    games = tables["games"][["game_id", "round"]]
    apps = apps.merge(games, on="game_id", how="left")

    logs: Dict[str, List[Dict[str, Any]]] = {}
    for pid, grp in apps.groupby("player_id"):
        logs[str(int(pid))] = [
            {
                "date": str(r["date"]),
                "matchday": str(r["round"]),
                "opponent": club_display_name(r["opponent"]),
                "venue": str(r["venue"]),
                "started": bool(r["started"]),
                "minutes_played": int(r["minutes_played"]),
                "goals": int(r["goals"]),
                "assists": int(r["assists"]),
                "yellow_card": bool(r["yellow_cards"] > 0),
                "red_card": bool(r["red_cards"] > 0),
            }
            for _, r in grp.iterrows()
        ]
    return logs


def build_opposition_profiles(
    tables: Dict[str, pd.DataFrame],
    season: int,
    real_matches: Optional[pd.DataFrame] = None,
) -> Dict[str, Any]:
    """What each club conceded in one season, from recorded goals, assists and match stats.

    - by position: goals and assists conceded per game to opposing players, grouped by the
      scorer's / assister's pitch role (Transfermarkt sub-position)
    - by formation: goals conceded per game against opponents lining up in each formation
    - team totals: shots, shots on target and corners conceded per game (football-data.co.uk)
    - defensive rating: 0-10, linear in goals conceded per game across the league (10 = fewest)
    """
    games = tables["games"]
    games = games[games["season"] == season].copy()
    apps = tables["appearances"]
    apps = apps[apps["season"] == season]
    roles = tables["players"].set_index("player_id")["sub_position"].map(SUB_POSITION_ROLES)

    apps = apps.assign(role=apps["player_id"].map(roles))
    games_played: Dict[str, int] = {}
    conceded: Dict[str, float] = {}
    for _, g in games.iterrows():
        for side, other in (("home", "away"), ("away", "home")):
            club = club_display_name(g[f"{side}_club_name"])
            games_played[club] = games_played.get(club, 0) + 1
            conceded[club] = conceded.get(club, 0.0) + float(g[f"{other}_club_goals"])

    # Goals/assists by opposing players, attributed to the club that conceded (the opponent column).
    apps = apps.assign(conceding_club=apps["opponent"].map(club_display_name))
    by_role = apps.groupby(["conceding_club", "role"])[["goals", "assists"]].sum()

    # Goals conceded by formation the opponent used.
    form_rows = []
    for _, g in games.iterrows():
        form_rows.append((club_display_name(g["home_club_name"]), g["away_club_formation"], g["away_club_goals"]))
        form_rows.append((club_display_name(g["away_club_name"]), g["home_club_formation"], g["home_club_goals"]))
    forms = pd.DataFrame(form_rows, columns=["club", "opp_formation", "goals_conceded"]).dropna()
    forms["opp_formation"] = forms["opp_formation"].astype(str).str.replace(" Diamond", "", regex=False)
    form_stats = forms.groupby(["club", "opp_formation"])["goals_conceded"].agg(["mean", "size"])

    team_totals: Dict[str, Dict[str, float]] = {}
    if real_matches is not None and not real_matches.empty:
        from data_ingestion.fetch_real_matches import canonical_real_team

        season_code = f"{str(season)[-2:]}{str(season + 1)[-2:]}"
        rm = real_matches[real_matches["Season"].astype(str) == season_code]
        acc: Dict[str, List[float]] = {}
        for _, m in rm.iterrows():
            for team, shots, sot, corners in (
                (m["HomeTeam"], m["AS"], m["AST"], m.get("AC", np.nan)),
                (m["AwayTeam"], m["HS"], m["HST"], m.get("HC", np.nan)),
            ):
                key = canonical_real_team(str(team))
                acc.setdefault(key, []).append((float(shots), float(sot), float(corners)))
        for key, vals in acc.items():
            arr = np.array(vals, dtype=float)
            team_totals[key] = {
                "shots_conceded_per_game": round(float(np.nanmean(arr[:, 0])), 2),
                "shots_on_target_conceded_per_game": round(float(np.nanmean(arr[:, 1])), 2),
                "corners_conceded_per_game": round(float(np.nanmean(arr[:, 2])), 2),
            }

    ga_per_game = {c: conceded[c] / games_played[c] for c in games_played}
    lo, hi = min(ga_per_game.values()), max(ga_per_game.values())

    profiles: Dict[str, Any] = {}
    for club in sorted(games_played):
        n = games_played[club]
        positions = {}
        for role in OPPOSITION_ROLES:
            g_c = float(by_role.loc[(club, role), "goals"]) if (club, role) in by_role.index else 0.0
            a_c = float(by_role.loc[(club, role), "assists"]) if (club, role) in by_role.index else 0.0
            positions[role] = {
                "goals_conceded_per_game": round(g_c / n, 2),
                "assists_conceded_per_game": round(a_c / n, 2),
                "goals_conceded_total": int(g_c),
                "assists_conceded_total": int(a_c),
            }
        formations = {}
        if club in form_stats.index.get_level_values(0):
            for fmt, row in form_stats.loc[club].iterrows():
                formations[str(fmt)] = {
                    "goals_conceded_per_game": round(float(row["mean"]), 2),
                    "matches": int(row["size"]),
                }

        from data_ingestion.fetch_real_matches import canonical_real_team

        totals = team_totals.get(canonical_real_team(club), {})
        rating = 10.0 if hi == lo else 10.0 * (hi - ga_per_game[club]) / (hi - lo)
        profiles[club] = {
            "club": club,
            "season": season_label(season),
            "matches": n,
            "goals_conceded_per_game": round(ga_per_game[club], 2),
            **totals,
            "positions": positions,
            "formations": formations,
            "overall_defensive_rating": round(rating, 1),
            "source": SOURCE_NAME + ("; shots/corners: football-data.co.uk" if totals else ""),
        }
    return profiles
