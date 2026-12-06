"""Pydantic Request & Response Schemas for Premier League FastAPI Microservice."""

from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


# --- Health & Metadata ---
class HealthResponse(BaseModel):
    status: str = "healthy"
    version: str = "1.0.0"
    models_loaded: Dict[str, bool]
    data_provenance: Optional[Dict[str, str]] = None
    account_storage: Optional[str] = None  # "postgresql" (persistent) or "sqlite"
    timestamp: str


# --- Transfer Value Predictor ---
class TransferPredictRequest(BaseModel):
    age: int = Field(24, ge=15, le=45, description="Player age in years")
    goals: int = Field(15, ge=0, le=60, description="Goals scored in season")
    assists: int = Field(8, ge=0, le=40, description="Assists in season")
    minutes_played: int = Field(2400, ge=90, le=4500, description="Total season minutes")
    position: str = Field("FW", description="Player position token: FW, MF, DF, GK")


class HistoricalTrendPoint(BaseModel):
    name: str
    actual_value: float
    fitted_value: float
    goals: int
    assists: int
    position: str


class TransferPredictResponse(BaseModel):
    valuation_eur_m: float
    age: int
    goals: int
    assists: int
    minutes_played: int
    position: str
    r2_score: float
    mae_score: float
    historical_trend: List[HistoricalTrendPoint]
    evaluation: Optional[Dict[str, Any]] = None


# --- Match Outcome Predictor ---
class MatchPredictRequest(BaseModel):
    home_team: str = Field("Arsenal", description="Home club name")
    away_team: str = Field("Chelsea", description="Away club name")
    home_possession: float = Field(55.0, ge=20.0, le=80.0, description="Expected home possession percentage")
    home_shots: int = Field(15, ge=1, le=40, description="Expected home shots")
    away_shots: int = Field(9, ge=1, le=40, description="Expected away shots")
    home_goals: int = Field(0, ge=0, le=10, description="Current live home goals (used only in in_play mode)")
    away_goals: int = Field(0, ge=0, le=10, description="Current live away goals (used only in in_play mode)")
    home_form_points: float = Field(10.0, ge=0.0, le=15.0, description="Home form points over last 5 matches")
    away_form_points: float = Field(6.0, ge=0.0, le=15.0, description="Away form points over last 5 matches")
    prediction_mode: Optional[str] = Field("pre_match", description="Simulation mode: 'pre_match' or 'in_play'")
    match_minute: Optional[int] = Field(65, ge=1, le=95, description="Elapsed match minute for in_play simulation")
    referee_name: Optional[str] = Field("Anthony Taylor", description="Assigned match referee")
    referee_yellows_per_game: Optional[float] = Field(4.62, description="Referee historical yellow cards per game")
    referee_strictness_index: Optional[float] = Field(6.50, description="Calculated referee strictness index (1.0 - 10.0)")


class MatchPredictResponse(BaseModel):
    home_team: str
    away_team: str
    mode: str = "pre_match"
    predicted_outcome: str
    outcome_code: str
    confidence: float
    probabilities: Dict[str, float]
    tactical_diffs: Dict[str, float]
    projected_score: Optional[Dict[str, float]] = None
    fair_odds: Optional[Dict[str, float]] = None
    key_drivers: Optional[List[str]] = None
    referee_impact: Optional[Dict[str, Any]] = None
    outcome_signal: Optional[Dict[str, Any]] = None
    model_info: Optional[Dict[str, Any]] = None


# --- Player Scouting System ---
class ScoutTwinRequest(BaseModel):
    """Either a player_name, or season totals for a custom profile (converted to per-90 rates)."""

    player_name: Optional[str] = Field(None, description="Exact or partial player name match")
    goals: Optional[int] = Field(None, ge=0, le=60)
    assists: Optional[int] = Field(None, ge=0, le=40)
    yellow_cards: Optional[int] = Field(None, ge=0, le=20)
    red_cards: Optional[int] = Field(None, ge=0, le=5)
    minutes_played: Optional[int] = Field(None, ge=900, le=3420, description="Season minutes (900+ for stable rates)")


class PlayerTwin(BaseModel):
    name: str
    club: str
    position: str
    age: int
    similarity_pct: float
    valuation_eur_m: float
    cluster_archetype: str
    pca_x: float
    pca_y: float


class ClusterMapPoint(BaseModel):
    name: str
    club: str
    position: str
    cluster_id: int
    cluster_archetype: str
    pca_x: float
    pca_y: float
    market_value: float


class ScoutTwinResponse(BaseModel):
    target_player: str
    club: str
    position: str
    cluster_id: int
    cluster_archetype: str
    pca_coords: Dict[str, float]
    top_twins: List[PlayerTwin]
    all_cluster_points: List[ClusterMapPoint]
    scouting_metrics: Optional[List[str]] = None
    target_metrics: Optional[Dict[str, float]] = None
    evaluation: Optional[Dict[str, Any]] = None


# --- Fixtures Hub Schemas ---
class FixtureItem(BaseModel):
    fixture_id: str
    date: str
    kickoff_time: str
    status: str  # SCHEDULED, LIVE, FT
    minute: Optional[int] = None
    home_team: str
    away_team: str
    home_score: Optional[int] = None
    away_score: Optional[int] = None
    lineups_status: str  # LINEUPS_CONFIRMED, EXPECTED_LINEUPS
    referee: Dict[str, Any]
    venue: str
    home_win_prob: float
    draw_prob: float
    away_win_prob: float


class FixturesResponse(BaseModel):
    date: str
    total_fixtures: int
    fixtures: List[FixtureItem]


# --- Opposition / Against Analytics ---
class PositionalConcededStat(BaseModel):
    shots_conceded_per_game: float
    tackles_conceded_per_game: float
    key_passes_conceded_per_game: float
    vulnerability_score: float


class OppositionConcededTeam(BaseModel):
    club: str
    positions: Dict[str, PositionalConcededStat]
    formations: Dict[str, Any]
    overall_defensive_rating: float


# --- H2H Snapshot Schemas ---
class H2HPlayerProp(BaseModel):
    player_name: str
    club: str
    prop_type: str  # e.g., "2+ Shots on Target", "3+ Tackles", "1+ Foul Committed"
    hit_rate: str  # e.g. "8/10 matches"
    hit_percentage: float
    avg_per_game: float


class H2HResponse(BaseModel):
    home_team: str
    away_team: str
    total_matches_analyzed: int
    home_wins: int
    draws: int
    away_wins: int
    home_win_rate: float
    draw_rate: float
    away_win_rate: float
    avg_goals_home: float
    avg_goals_away: float
    avg_total_corners: float
    avg_total_cards: float
    btts_rate: float
    top_player_props: List[H2HPlayerProp]
    data_source: str = "none"
    data_note: Optional[str] = None


# --- Season Leaderboards Schemas ---
class LeaderboardPlayer(BaseModel):
    rank: int
    # Dataset (detailed Premier League) rows carry player_id/age/minutes; live world-league rows
    # carry espn ids instead, so those fields are optional.
    player_id: Optional[int] = None
    name: str
    club: str
    position: str = ""
    age: Optional[int] = None
    stat_name: str
    stat_value: float
    per_90_value: float = 0.0
    appearances: int
    minutes_played: Optional[int] = None
    goals: int = 0
    assists: int = 0
    yellow_cards: int = 0
    red_cards: int = 0
    market_value_eur_m: float = 0.0
    # Live world-league rows only
    player_slug: Optional[str] = None
    team_logo: Optional[str] = None
    league: Optional[str] = None
    per_game_value: Optional[float] = None
    # A curated photo when ESPN has no headshot for the player.
    photo: Optional[str] = None


class LeaderboardsResponse(BaseModel):
    stat_category: str
    leaders: List[LeaderboardPlayer]
    season: Optional[str] = None
    data_source: Optional[str] = None
    league: Optional[str] = None
    league_name: Optional[str] = None
    live: bool = False
    unavailable_leagues: List[str] = []
    # Combined views: each league's season, e.g. "2026 MLS" next to "2026-27 Premier League".
    seasons: List[Dict[str, str]] = []
    # Per-90 rankings only count players with at least this many minutes.
    min_minutes_per90: Optional[int] = None
    minutes_loading: int = 0  # per-90: players whose minutes are still being looked up


# --- Alert System Schemas ---
# Telegram numeric chat IDs (groups are negative) or public @channel usernames
TELEGRAM_CHAT_ID_PATTERN = r"^(-?\d{1,20}|@[A-Za-z0-9_]{5,32})$"


class TelegramAlertTestRequest(BaseModel):
    chat_id: str = Field(..., pattern=TELEGRAM_CHAT_ID_PATTERN, description="Target Telegram chat ID")


class TelegramAlertResponse(BaseModel):
    alert_id: str
    status: str
    chat_id: str
    message: str
    timestamp: str


class InPlayFoulSubscribeRequest(BaseModel):
    chat_id: str = Field(..., pattern=TELEGRAM_CHAT_ID_PATTERN, description="Telegram chat ID for alert delivery")
    foul_threshold: int = Field(2, ge=1, le=10, description="Notify when player hits or exceeds this foul count")
    player_name: Optional[str] = Field("ANY_PLAYER", max_length=80, description="Specific player name or ANY_PLAYER")
    email: Optional[str] = Field(
        None,
        max_length=254,
        pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$",
        description="Optional email for secondary notification dispatch",
    )


class InPlayFoulSubscribeResponse(BaseModel):
    subscription_id: str
    chat_id: str
    foul_threshold: int
    player_name: str
    status: str = "subscribed"
    created_at: str


# --- Global Multi-League Schemas (PlayerStats mirror) ---
class GlobalLeagueItem(BaseModel):
    slug: str
    name: str
    country: str
    country_tag: str
    flag: str
    season: str
    crest: str
    quick_categories: List[str]


class GlobalLeaguesResponse(BaseModel):
    leagues: List[GlobalLeagueItem]


class GlobalFixtureMatch(BaseModel):
    id: str
    home_team: str
    away_team: str
    kickoff: str
    match_clock: str
    lineups_status: str
    referee_name: str
    referee_yellows: float
    referee_reds: float
    h2h_ready: bool
    espn_league: Optional[str] = "all"
    league_name: Optional[str] = None
    league_slug: Optional[str] = None
    status_state: Optional[str] = "upcoming"
    status_label: Optional[str] = None
    home_abbr: Optional[str] = None
    away_abbr: Optional[str] = None
    home_logo: Optional[str] = None
    away_logo: Optional[str] = None
    home_score: Optional[int] = None
    away_score: Optional[int] = None
    venue: Optional[str] = None
    goals: Optional[List[Dict[str, str]]] = None
    yellow_cards: Optional[int] = 0
    red_cards: Optional[int] = 0


class GlobalCompetitionFixtures(BaseModel):
    league_name: str
    league_slug: str
    country_tag: str
    flag: str
    crest: str
    matches: List[GlobalFixtureMatch]


class GlobalFixturesResponse(BaseModel):
    selected_date: str
    total_matches: int
    competitions: List[GlobalCompetitionFixtures]
    source: Optional[str] = "espn_live"
    live_count: Optional[int] = 0
    completed_count: Optional[int] = 0
    upcoming_count: Optional[int] = 0


class GlobalSearchResponse(BaseModel):
    query: str
    players: List[Dict[str, Any]]
    teams: List[Dict[str, Any]]


class LiveNewsItem(BaseModel):
    id: str
    category: str
    club: str
    headline: str
    summary: str
    pub_date: str
    timestamp: str
    source: str
    link: Optional[str] = None


