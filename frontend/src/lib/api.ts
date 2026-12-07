/**
 * Typed API client for FastAPI Premier League ML Microservice.
 */

import { authHeaders } from "./session";
import { registerPlayerPhotos } from "./logos";

const rawBase = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8001";
/** Absolute base URL of the FastAPI v1 API (set NEXT_PUBLIC_API_URL at build time). */
export const API_BASE = rawBase.endsWith("/api/v1") ? rawBase : `${rawBase.replace(/\/+$/, "")}/api/v1`;

/** Error carrying the HTTP status and the backend's `detail` message when present. */
export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function apiError(res: Response, fallback: string): Promise<ApiError> {
  let detail = fallback;
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") detail = body.detail;
    else if (Array.isArray(body?.detail) && body.detail[0]?.msg) detail = body.detail[0].msg;
  } catch {
    // keep fallback
  }
  if (res.status === 401) detail = "Please sign in to use this feature.";
  return new ApiError(res.status, detail);
}

export interface HealthStatus {
  status: string;
  version: string;
  models_loaded: {
    transfer_model: boolean;
    match_model: boolean;
    scouting_model: boolean;
    players_data: boolean;
    matches_data: boolean;
  };
  timestamp: string;
}

/** One real Premier League player-season (transfermarkt-datasets, CC0). */
export interface PlayerRecord {
  player_id: number;
  name: string;
  /** Transfermarkt portrait (transfermarkt-datasets), when there is one. */
  photo?: string | null;
  club: string;
  age: number;
  position: string;
  sub_position?: string;
  season_label?: string;
  appearances?: number;
  starts?: number;
  minutes_played: number;
  goals: number;
  assists: number;
  yellow_cards?: number;
  red_cards?: number;
  goals_per_90?: number;
  assists_per_90?: number;
  cards_per_90?: number;
  market_value_eur_m: number;
  valuation_date?: string;
  cluster_id?: number;
  cluster_archetype?: string;
  pca_x?: number;
  pca_y?: number;
}

export interface TransferPredictRequest {
  age: number;
  goals: number;
  assists: number;
  minutes_played: number;
  position: string;
}

export interface HistoricalTrendPoint {
  name: string;
  actual_value: number;
  fitted_value: number;
  goals: number;
  assists: number;
  position: string;
}

export interface TransferPredictResponse {
  valuation_eur_m: number;
  age: number;
  goals: number;
  assists: number;
  minutes_played: number;
  position: string;
  r2_score: number;
  mae_score: number;
  historical_trend: HistoricalTrendPoint[];
  evaluation?: ModelEvaluation;
}

/** Held-out evaluation reported by a trained model bundle. */
export interface ModelEvaluation {
  split?: string;
  train_seasons?: string;
  test_seasons?: string;
  test_season?: string;
  test_rows?: number;
  test_mae?: number;
  test_r2?: number;
  baseline_test_mae?: number;
  silhouette_score?: number;
  n_clusters?: number;
  [key: string]: unknown;
}

export interface MatchPredictRequest {
  home_team: string;
  away_team: string;
  home_possession: number;
  home_shots: number;
  away_shots: number;
  home_goals: number;
  away_goals: number;
  home_form_points: number;
  away_form_points: number;
  prediction_mode?: "pre_match" | "in_play";
  match_minute?: number;
  referee_name?: string;
  referee_yellows_per_game?: number;
  referee_strictness_index?: number;
}

export interface MatchPredictResponse {
  home_team: string;
  away_team: string;
  mode?: string;
  predicted_outcome: string;
  outcome_code: string;
  confidence: number;
  probabilities: {
    "Home Win": number;
    Draw: number;
    "Away Win": number;
  };
  tactical_diffs: {
    goal_diff: number;
    shot_diff: number;
    possession_diff: number;
    form_diff: number;
  };
  projected_score?: {
    home_xg: number;
    away_xg: number;
  };
  fair_odds?: {
    "Home Win": number;
    Draw: number;
    "Away Win": number;
  };
  key_drivers?: string[];
  referee_impact?: {
    referee_name: string;
    yellows_per_game: number;
    strictness_index: number;
  };
  outcome_signal?: MatchOutcomeSignal | null;
  model_info?: MatchModelInfo | null;
}

export interface MatchOutcomeSignal {
  tier: "STRONG_LEAN" | "LEAN" | "TOSS_UP";
  label: string;
  model_pick: string;
  model_pick_prob: number;
  double_chance_code: "1X" | "X2";
  double_chance_label: string;
  double_chance_prob: number;
  double_chance_model_odds: number;
  backtest_tier: {
    threshold_pct: number;
    matches: number;
    coverage_pct: number;
    win_rate_pct: number;
    double_chance_pct: number;
  } | null;
  test_period: string | null;
  model_beats_market: boolean | null;
  advisory: string;
  disclaimer: string;
}

export interface MatchModelInfo {
  model_name: string | null;
  real_matches_trained: number | null;
  test_period: string | null;
  test_matches: number | null;
  test_accuracy_pct: number | null;
  test_log_loss: number | null;
  market_accuracy_pct: number | null;
  market_log_loss: number | null;
  model_beats_market: boolean | null;
}

export interface PlayerTwin {
  name: string;
  club: string;
  position: string;
  age: number;
  similarity_pct: number;
  valuation_eur_m: number;
  cluster_archetype: string;
  pca_x: number;
  pca_y: number;
}

export interface ClusterMapPoint {
  name: string;
  club: string;
  position: string;
  cluster_id: number;
  cluster_archetype: string;
  pca_x: number;
  pca_y: number;
  market_value: number;
}

export interface ScoutTwinResponse {
  target_player: string;
  club: string;
  position: string;
  cluster_id: number;
  cluster_archetype: string;
  pca_coords: { x: number; y: number };
  top_twins: PlayerTwin[];
  all_cluster_points: ClusterMapPoint[];
  scouting_metrics?: string[];
  target_metrics?: Record<string, number>;
  evaluation?: ModelEvaluation;
}

export interface ScoutCustomProfile {
  goals: number;
  assists: number;
  yellow_cards: number;
  red_cards: number;
  minutes_played: number;
}

/* ── Fixtures Hub Types ── */
export interface RefereeInfo {
  referee_name: string;
  matches_officiated: number;
  yellow_cards_per_game: number;
  red_cards_per_game: number;
  fouls_per_game: number;
  penalties_awarded_per_game?: number;
  referee_strictness_index: number;
}

export interface FixtureItem {
  fixture_id: string;
  date: string;
  kickoff_time: string;
  status: "SCHEDULED" | "LIVE" | "FT";
  minute?: number;
  home_team: string;
  away_team: string;
  home_score?: number;
  away_score?: number;
  lineups_status: "LINEUPS_CONFIRMED" | "EXPECTED_LINEUPS";
  referee: RefereeInfo;
  venue: string;
  home_win_prob: number;
  draw_prob: number;
  away_win_prob: number;
}

export interface FixturesResponse {
  date: string;
  total_fixtures: number;
  fixtures: FixtureItem[];
}

/* ── Filtered Player Stats ── */
export interface FilteredPlayerRecord {
  player_id: number;
  name: string;
  club: string;
  position: string;
  age: number;
  market_value_eur_m: number;
  sample_size: string;
  matches_filtered: number;
  starts: number;
  minutes_played: number;
  goals: number;
  assists: number;
  yellow_cards: number;
  red_cards: number;
  goals_per_90: number;
  assists_per_90: number;
  logs_preview: PlayerMatchLog[];
}

/** One real Premier League appearance. */
export interface PlayerMatchLog {
  date: string;
  matchday: string;
  opponent: string;
  venue: "H" | "A";
  started: boolean;
  minutes_played: number;
  goals: number;
  assists: number;
  yellow_card: boolean;
  red_card: boolean;
}

export interface FilteredPlayersResponse {
  filters_applied: Record<string, any>;
  season?: string | null;
  data_source?: string;
  total_players_matched: number;
  players: FilteredPlayerRecord[];
}

/* ── Opposition / Against Stats (real, latest season) ── */
export interface PositionalConcededStat {
  goals_conceded_per_game: number;
  assists_conceded_per_game: number;
  goals_conceded_total: number;
  assists_conceded_total: number;
  /** League average goals + assists conceded per game to this role. */
  league_average_per_game?: number;
  /** 1 = conceded the fewest goals + assists to this role in the league. */
  league_rank?: number;
}

export interface ConcededSplit {
  matches: number;
  goals_conceded: number;
  goals_conceded_per_game: number;
  clean_sheets: number;
  conceded_2_plus: number;
}

export interface ConcededMatch {
  date: string;
  opponent: string;
  venue: "H" | "A";
  goals_for: number;
  goals_against: number;
  opponent_formation: string | null;
}

export interface ScorerAgainst {
  player_id: number;
  name: string;
  club: string;
  goals: number;
  assists: number;
  photo?: string | null;
}

export interface OppositionLeagueClub {
  name: string;
  /** Slug for the live ESPN team page; null when ESPN doesn't cover the league. */
  espn_slug: string | null;
}

export interface OppositionLeague {
  /** Transfermarkt competition code: GB1, ES1, L1... */
  code: string;
  name: string;
  country: string;
  season: string;
  matches: number;
  /** Shots and corners conceded are only available for the Premier League. */
  has_shots: boolean;
  clubs: OppositionLeagueClub[];
}

export interface OppositionConcededTeam {
  club: string;
  season: string;
  matches: number;
  league?: { code: string; name: string; country: string; clubs: number; has_shots: boolean };
  goals_conceded_per_game: number;
  goals_conceded_total?: number;
  /** 1 = fewest goals conceded in the league. */
  goals_conceded_rank?: number;
  league_goals_conceded_per_game?: number;
  /** Own goals, goalkeepers' goals and scorers without a recorded position. */
  other_goals_conceded?: number;
  shots_conceded_per_game?: number;
  shots_on_target_conceded_per_game?: number;
  corners_conceded_per_game?: number;
  overall?: ConcededSplit;
  home?: ConcededSplit;
  away?: ConcededSplit;
  matches_list?: ConcededMatch[];
  top_scorers_against?: ScorerAgainst[];
  positions: Record<string, PositionalConcededStat>;
  formations: Record<string, { goals_conceded_per_game: number; matches: number }>;
  overall_defensive_rating: number;
  source: string;
}

/* ── H2H Snapshot ── */
export interface H2HPlayerProp {
  player_name: string;
  club: string;
  prop_type: string;
  hit_rate: string;
  hit_percentage: number;
  avg_per_game: number;
}

export interface H2HResponse {
  home_team: string;
  away_team: string;
  total_matches_analyzed: number;
  home_wins: number;
  draws: number;
  away_wins: number;
  home_win_rate: number;
  draw_rate: number;
  away_win_rate: number;
  avg_goals_home: number;
  avg_goals_away: number;
  avg_total_corners: number;
  avg_total_cards: number;
  btts_rate: number;
  top_player_props: H2HPlayerProp[];
  data_source?: string;
  data_note?: string | null;
}

/* ── Leaderboards ── */
export interface LeaderboardPlayer {
  rank: number;
  /** Present on detailed Premier League rows; live world-league rows use player_slug instead. */
  player_id?: number | null;
  name: string;
  club: string;
  position: string;
  age?: number | null;
  stat_name: string;
  stat_value: number;
  per_90_value: number;
  appearances: number;
  minutes_played?: number | null;
  goals?: number;
  assists?: number;
  yellow_cards?: number;
  red_cards?: number;
  market_value_eur_m?: number;
  /** Live world-league rows: "espn-<id>-<name>", usable with /player/[id]. */
  player_slug?: string | null;
  team_logo?: string | null;
  league?: string | null;
  per_game_value?: number | null;
  /** A curated photo for players ESPN has no headshot for. */
  photo?: string | null;
}

export interface LeaderboardsResponse {
  stat_category: string;
  leaders: LeaderboardPlayer[];
  season?: string | null;
  data_source?: string | null;
  league?: string | null;
  league_name?: string | null;
  live?: boolean;
  unavailable_leagues?: string[];
  /** Combined views: each league's season label. */
  seasons?: { league: string; season: string }[];
  /** Per-90 rankings only include players with at least this many minutes. */
  min_minutes_per90?: number | null;
  minutes_loading?: number;
}

/* ── Core API Client Methods ── */
export async function fetchHealth(): Promise<HealthStatus> {
  const res = await fetch(`${API_BASE}/health`, { cache: "no-store" });
  if (!res.ok) throw new Error("FastAPI healthcheck failed");
  return res.json();
}

export async function fetchPlayers(): Promise<PlayerRecord[]> {
  const res = await fetch(`${API_BASE}/players`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch players");
  const players: PlayerRecord[] = await res.json();
  registerPlayerPhotos(players);
  return players;
}

export async function fetchClubs(): Promise<string[]> {
  const res = await fetch(`${API_BASE}/clubs`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch clubs");
  return res.json();
}

export async function predictTransferValue(
  payload: TransferPredictRequest
): Promise<TransferPredictResponse> {
  const res = await fetch(`${API_BASE}/predict/transfer-value`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Transfer prediction failed");
  return res.json();
}

export async function predictMatchOutcome(
  payload: MatchPredictRequest
): Promise<MatchPredictResponse> {
  const res = await fetch(`${API_BASE}/predict/match-outcome`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Match prediction failed");
  return res.json();
}

export async function scoutPlayerTwin(
  playerName: string
): Promise<ScoutTwinResponse> {
  const res = await fetch(`${API_BASE}/predict/scout-twin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ player_name: playerName }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.detail || "Player scouting query failed");
  }
  return res.json();
}

/* ── New Feature Suite Client Functions ── */
export async function fetchFixtures(date?: string): Promise<FixturesResponse> {
  const url = date ? `${API_BASE}/fixtures?date=${encodeURIComponent(date)}` : `${API_BASE}/fixtures`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch fixtures");
  return res.json();
}

export async function fetchFilteredPlayerStats(params: {
  sample_size?: string;
  min_minutes?: number;
  started_only?: boolean;
  venue?: string;
  competition?: string;
  club?: string;
  position?: string;
}): Promise<FilteredPlayersResponse> {
  const query = new URLSearchParams();
  if (params.sample_size) query.set("sample_size", params.sample_size);
  if (params.min_minutes !== undefined) query.set("min_minutes", params.min_minutes.toString());
  if (params.started_only !== undefined) query.set("started_only", params.started_only.toString());
  if (params.venue) query.set("venue", params.venue);
  if (params.competition) query.set("competition", params.competition);
  if (params.club) query.set("club", params.club);
  if (params.position) query.set("position", params.position);

  const res = await fetch(`${API_BASE}/players/stats/filtered?${query.toString()}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch filtered player stats");
  return res.json();
}

export async function fetchOppositionAgainst(club?: string): Promise<Record<string, OppositionConcededTeam> | OppositionConcededTeam> {
  const url = club ? `${API_BASE}/opposition-against?club=${encodeURIComponent(club)}` : `${API_BASE}/opposition-against`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch opposition conceded stats");
  return res.json();
}

/** One club's opposition profile; throws ApiError (404 when the club wasn't in that season). */
export async function fetchOppositionLeagues(): Promise<OppositionLeague[]> {
  const res = await fetch(`${API_BASE}/opposition/leagues`, { cache: "no-store" });
  if (!res.ok) throw await apiError(res, "Could not load the list of leagues");
  return res.json();
}

export async function fetchOppositionClub(club: string, league: string = "GB1"): Promise<OppositionConcededTeam> {
  const params = new URLSearchParams({ club, league });
  const res = await fetch(`${API_BASE}/opposition-against?${params}`, { cache: "no-store" });
  if (!res.ok) throw await apiError(res, "Could not load this club's defensive profile");
  return res.json();
}

export async function fetchH2H(homeTeam: string, awayTeam: string): Promise<H2HResponse> {
  const res = await fetch(`${API_BASE}/h2h/${encodeURIComponent(homeTeam)}/${encodeURIComponent(awayTeam)}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch H2H snapshot");
  return res.json();
}

export async function fetchLeaderboards(
  category: string = "goals",
  limit: number = 15,
  league?: string
): Promise<LeaderboardsResponse> {
  const leagueParam = league ? `&league=${encodeURIComponent(league)}` : "";
  const res = await fetch(
    `${API_BASE}/leaderboards?category=${encodeURIComponent(category)}&limit=${limit}${leagueParam}`,
    { cache: "no-store" }
  );
  if (!res.ok) throw await apiError(res, "Failed to fetch leaderboards");
  return res.json();
}

export interface LeaderboardLeague {
  slug: string;
  name: string;
  region: string;
  kind: "all" | "league" | "cup";
  /** "europe", "americas", "asia" or "world" (the all-leagues view). */
  group?: string;
}

export interface LeaderboardLeaguesResponse {
  detailed: { id: string; name: string; categories: string[] };
  live_categories: string[];
  leagues: LeaderboardLeague[];
}

export async function fetchLeaderboardLeagues(): Promise<LeaderboardLeaguesResponse> {
  const res = await fetch(`${API_BASE}/leaderboards/leagues`, { cache: "no-store" });
  if (!res.ok) throw await apiError(res, "Failed to fetch leagues");
  return res.json();
}

/** ESPN headshot for a live leaderboard row ("espn-<id>-<name>"), or null. */
export function espnHeadshot(playerSlug?: string | null): string | null {
  const m = /^espn-(\d+)-/.exec(playerSlug || "");
  return m ? `https://a.espncdn.com/i/headshots/soccer/players/full/${m[1]}.png` : null;
}

export interface AlertsStatusResponse {
  telegram_configured: boolean;
  football_data_configured: boolean;
  active_subscriptions: number;
  recent_dispatches: number;
}

export async function fetchAlertsStatus(): Promise<AlertsStatusResponse> {
  const res = await fetch(`${API_BASE}/alerts/status`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch alerts status");
  return res.json();
}

export async function fetchInPlayMatches(): Promise<any[]> {
  const res = await fetch(`${API_BASE}/inplay/matches`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch in-play matches");
  return res.json();
}

export async function testTelegramAlert(chatId: string): Promise<any> {
  const res = await fetch(`${API_BASE}/alerts/telegram/test`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ chat_id: chatId }),
  });
  if (!res.ok) throw await apiError(res, "Failed to send test alert");
  return res.json();
}

export async function subscribeInPlayFouls(payload: {
  chat_id: string;
  foul_threshold: number;
  player_name?: string;
  email?: string;
}): Promise<any> {
  const res = await fetch(`${API_BASE}/inplay/fouls/subscribe`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await apiError(res, "Failed to register foul subscription");
  return res.json();
}

export async function triggerInPlayFoul(params: {
  player_name: string;
  club?: string;
  fouls?: number;
  minute?: number;
  match_str?: string;
}): Promise<any> {
  const query = new URLSearchParams({
    player_name: params.player_name,
    club: params.club || "Arsenal",
    fouls: (params.fouls || 3).toString(),
    minute: (params.minute || 65).toString(),
    match_str: params.match_str || "Arsenal vs Chelsea",
  });
  const res = await fetch(`${API_BASE}/inplay/fouls/trigger?${query.toString()}`, {
    method: "POST",
    headers: { ...authHeaders() },
  });
  if (!res.ok) throw await apiError(res, "Failed to trigger foul event");
  return res.json();
}

// ═══════════════════════════════════════════════════════════════════════════
// Global Multi-League API Client (playerstats.football architecture)
// ═══════════════════════════════════════════════════════════════════════════

export interface GlobalLeagueItem {
  slug: string;
  name: string;
  country: string;
  country_tag: string;
  flag: string;
  season: string;
  crest: string;
  quick_categories: string[];
}

export interface GlobalLeaguesResponse {
  leagues: GlobalLeagueItem[];
}

export interface GlobalFixtureMatch {
  id: string;
  home_team: string;
  away_team: string;
  kickoff: string;
  match_clock: string;
  lineups_status: string;
  referee_name: string;
  referee_yellows: number;
  referee_reds: number;
  h2h_ready: boolean;
}

export interface GlobalCompetitionFixtures {
  league_name: string;
  league_slug: string;
  country_tag: string;
  flag: string;
  crest: string;
  matches: GlobalFixtureMatch[];
}

export interface GlobalFixturesResponse {
  selected_date: string;
  total_matches: number;
  competitions: GlobalCompetitionFixtures[];
}

export interface LeagueStandingItem {
  rank: number;
  club: string;
  slug: string;
  mp: number;
  w: number;
  d: number;
  l: number;
  pts: number;
  form: string[];
}

export interface LeagueOverviewResponse {
  league: GlobalLeagueItem;
  standings: LeagueStandingItem[];
  fixtures: {
    date_heading: string;
    matches: {
      home_team: string;
      away_team: string;
      referee: string;
      yellow_avg: number;
      red_avg: number;
      time: string;
    }[];
  }[];
  stat_categories: {
    name: string;
    leaders: { player: string; club: string; val: number }[];
  }[];
}

export interface TeamStatsResponse {
  team: {
    name: string;
    slug: string;
    league: string;
    next_fixture: {
      opponent: string;
      date: string;
      is_today: boolean;
    };
  };
  competitions: string[];
  match_history: {
    date: string;
    opponent: string;
    comp: string;
    venue: "H" | "A";
    result: "W" | "D" | "L";
    score: string;
    possession: number;
    shots: number;
    sot: number;
    fouls: number;
    cards: number;
  }[];
  team_stats: Record<string, number>;
  against_stats: Record<string, number>;
}

export type GlobalTeamDetailResponse = TeamStatsResponse;

export interface PlayerProfileStatsResponse {
  player: {
    id: string;
    name: string;
    position: string;
    club: string;
    country: string;
    flag: string;
    age: number;
    photo: string;
  };
  season_stats?: {
    starts: number;
    goals: number;
    assists: number;
    shots: number;
    shots_on_target: number;
    yellow_cards: number;
  };
  source?: string;
  radar: Record<string, number>;
  competitions: string[];
  sample_size: string;
  started_only: boolean;
  match_history: {
    date: string;
    opponent: string;
    comp: string;
    venue: "H" | "A";
    result: "W" | "D" | "L";
    score: string;
    min: number;
    rating: number;
    goals: number;
    assists: number;
    shots: number;
    sot: number;
    tackles: number;
    fouls_won: number;
  }[];
}

export interface GlobalSearchResponse {
  query: string;
  players: {
    id: string;
    espn_id?: string;
    name: string;
    position: string;
    club: string;
    club_logo?: string;
    league?: string;
    jersey?: string;
    country: string;
    photo: string;
  }[];
  teams: {
    slug: string;
    name: string;
    league: string;
    country: string;
    crest: string;
  }[];
}

export interface LiveScoreboardGoal {
  player: string;
  clock: string;
  side: "home" | "away";
}

export interface LiveScoreboardMatch {
  id: string;
  espn_league: string;
  league_slug: string;
  league_name: string;
  country_tag: string;
  flag: string;
  crest: string;
  date_iso: string;
  kickoff: string;
  status_state: "live" | "upcoming" | "completed";
  status_label: string;
  match_clock: string;
  lineups_status: string;
  home_team: string;
  away_team: string;
  home_abbr: string;
  away_abbr: string;
  home_logo: string;
  away_logo: string;
  home_score: number | null;
  away_score: number | null;
  venue: string;
  goals: LiveScoreboardGoal[];
  yellow_cards: number;
  red_cards: number;
  referee_name: string;
  referee_yellows: number;
  referee_reds: number;
}

export interface LiveScoreboardResponse {
  selected_date: string;
  source: string;
  synced_at?: string;
  total_matches: number;
  live_count: number;
  completed_count: number;
  upcoming_count: number;
  competitions: {
    league_name: string;
    league_slug: string;
    country_tag: string;
    flag: string;
    crest: string;
    matches: LiveScoreboardMatch[];
  }[];
  matches: LiveScoreboardMatch[];
}

export interface LiveMatchDetailResponse {
  id: string;
  league: string;
  season: string;
  date_iso: string;
  status_state: "live" | "upcoming" | "completed";
  status_detail: string;
  venue: string;
  attendance?: number;
  referee: string;
  home: {
    id: string;
    name: string;
    abbr: string;
    logo: string;
    score?: string | null;
  };
  away: {
    id: string;
    name: string;
    abbr: string;
    logo: string;
    score?: string | null;
  };
  team_stats: {
    key: string;
    label: string;
    home: string;
    away: string;
  }[];
  timeline: {
    clock: string;
    type: string;
    text: string;
    player: string;
    secondary_player?: string;
    side: "home" | "away";
    scoring_play: boolean;
    card?: "yellow" | "red" | null;
  }[];
  rosters: {
    home: {
      id: string;
      name: string;
      jersey: string;
      position: string;
      starter: boolean;
      goals: string;
      assists: string;
      shots: string;
      sot: string;
      fouls: string;
      yellow: string;
      red: string;
    }[];
    away: {
      id: string;
      name: string;
      jersey: string;
      position: string;
      starter: boolean;
      goals: string;
      assists: string;
      shots: string;
      sot: string;
      fouls: string;
      yellow: string;
      red: string;
    }[];
  };
}

/** Status chip text: local kickoff time for upcoming matches, ESPN's clock/result otherwise. */
export function matchStatusLabel(match: Pick<LiveScoreboardMatch, "status_state" | "status_label" | "date_iso">): string {
  if (match.status_state === "upcoming" && match.date_iso) {
    const kickoff = new Date(match.date_iso);
    if (!Number.isNaN(kickoff.getTime())) {
      return kickoff.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }
  }
  return match.status_label;
}

export async function fetchLiveScoreboard(
  date?: string,
  league?: string
): Promise<LiveScoreboardResponse> {
  const params = new URLSearchParams();
  if (date) params.set("date", date);
  if (league && league !== "all") params.set("league", league);
  // Group matches by the viewer's local day (ESPN files them by US Eastern day otherwise).
  // Offset is taken at local noon of the selected day so DST changes are respected.
  const offsetProbe = date ? new Date(`${date}T12:00:00`) : new Date();
  const tzOffset = -(Number.isNaN(offsetProbe.getTime()) ? new Date() : offsetProbe).getTimezoneOffset();
  params.set("tz_offset", String(tzOffset));
  const res = await fetch(`${API_BASE}/live/scoreboard?${params.toString()}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch live scoreboard");
  return res.json();
}

export async function fetchLiveMatchDetail(
  eventId: string,
  league: string = "all"
): Promise<LiveMatchDetailResponse> {
  const res = await fetch(
    `${API_BASE}/live/match/${encodeURIComponent(eventId)}?league=${encodeURIComponent(league)}`,
    { cache: "no-store" }
  );
  if (!res.ok) throw new Error("Failed to fetch match scorecard detail");
  return res.json();
}

export async function fetchGlobalLeagues(): Promise<GlobalLeaguesResponse> {
  const res = await fetch(`${API_BASE}/global/leagues`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch global leagues");
  return res.json();
}

export async function fetchGlobalFixtures(date?: string): Promise<GlobalFixturesResponse> {
  const query = date ? `?date=${encodeURIComponent(date)}` : "";
  const res = await fetch(`${API_BASE}/global/fixtures${query}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch global fixtures");
  return res.json();
}

export async function fetchGlobalLeagueOverview(slug: string): Promise<LeagueOverviewResponse> {
  const res = await fetch(`${API_BASE}/global/league/${encodeURIComponent(slug)}/standings`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch league overview");
  return res.json();
}

export async function fetchGlobalTeamStats(slug: string, venue: string = "all", history: string = "last_30"): Promise<TeamStatsResponse> {
  const query = new URLSearchParams({ venue, history });
  const res = await fetch(`${API_BASE}/global/team/${encodeURIComponent(slug)}/stats?${query.toString()}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch team analytics");
  return res.json();
}

export const fetchGlobalTeamDetail = fetchGlobalTeamStats;

/* ── Team pages (/team/[slug]): real data for any club or national team ── */

export interface TeamMatchOpponent {
  name: string;
  slug: string;
  logo: string;
}

export interface TeamMatchStats {
  possession?: number;
  shots?: number;
  shots_on_target?: number;
  shots_conceded?: number;
  corners?: number;
  fouls?: number;
  yellow_cards?: number;
  red_cards?: number;
}

export interface TeamMatch {
  id: string;
  /** ISO date-time (UTC). */
  date: string;
  competition: string;
  competition_code: string;
  venue: "H" | "A";
  neutral: boolean;
  stadium: string;
  opponent: TeamMatchOpponent;
  state: "pre" | "in" | "post" | string;
  status_detail: string;
  completed: boolean;
  goals_for: number | null;
  goals_against: number | null;
}

export interface TeamResult extends TeamMatch {
  result: "W" | "D" | "L";
  /** ESPN box score for this match, when published (recent matches only). */
  stats: TeamMatchStats | null;
}

export interface TeamFixture extends TeamMatch {
  live: boolean;
}

export interface TeamProfileResponse {
  team: {
    id: string;
    slug: string;
    name: string;
    short_name: string;
    abbreviation: string;
    logo: string;
    color: string;
    league: { code: string; name: string } | null;
    standing: {
      summary: string;
      rank: number | null;
      played: number | null;
      wins: number | null;
      draws: number | null;
      losses: number | null;
      goals_for: number | null;
      goals_against: number | null;
      points: number | null;
    } | null;
  };
  competitions: { code: string; name: string }[];
  summary: {
    played: number;
    wins: number;
    draws: number;
    losses: number;
    goals_for: number;
    goals_against: number;
    clean_sheets: number;
    /** Oldest to newest. */
    form: ("W" | "D" | "L")[];
  };
  results: TeamResult[];
  fixtures: TeamFixture[];
  match_stats: (TeamMatchStats & { matches: number }) | null;
  squad: {
    id: string;
    name: string;
    jersey: string;
    position: string;
    age: number | null;
    nationality: string;
    photo: string;
  }[];
  source: string;
  updated_at: string;
}

/* ── League pages (/league/[slug]) ── */

export interface LeagueTeamRef {
  name: string;
  short_name: string;
  slug: string;
  logo: string;
}

export interface LeagueMatch {
  id: string;
  date: string;
  state: "pre" | "in" | "post" | string;
  status_detail: string;
  completed: boolean;
  stadium: string;
  home: LeagueTeamRef & { score: number | null; winner: boolean };
  away: LeagueTeamRef & { score: number | null; winner: boolean };
}

export interface LeagueLeader {
  name: string;
  player_slug: string;
  club: string;
  team_logo: string;
  value: number;
  appearances: number;
  photo?: string | null;
}

export interface LeagueProfileResponse {
  league: { slug: string; code: string; name: string; region: string; kind: string; season: string; logo: string };
  standings: {
    name: string;
    rows: {
      rank: number;
      team: LeagueTeamRef;
      played: number | null;
      wins: number | null;
      draws: number | null;
      losses: number | null;
      goals_for: number | null;
      goals_against: number | null;
      goal_difference: number | null;
      points: number | null;
      note: { description: string; color: string } | null;
    }[];
  }[];
  live: LeagueMatch[];
  results: LeagueMatch[];
  fixtures: LeagueMatch[];
  leaders: { goals: LeagueLeader[]; assists: LeagueLeader[] };
  source: string;
  updated_at: string;
}

export async function fetchLeagueProfile(slug: string): Promise<LeagueProfileResponse> {
  const res = await fetch(`${API_BASE}/leagues/${encodeURIComponent(slug)}`, { cache: "no-store" });
  if (!res.ok) throw await apiError(res, "Could not load this league");
  return res.json();
}

/* ── Player pages (/player/[id]) ── */

export interface PlayerStatLine {
  starts?: number | null;
  appearances?: number | null;
  goals?: number | null;
  assists?: number | null;
  shots?: number | null;
  shots_on_target?: number | null;
  fouls_committed?: number | null;
  fouls_suffered?: number | null;
  yellow_cards?: number | null;
  red_cards?: number | null;
  offsides?: number | null;
  saves?: number | null;
  goals_conceded?: number | null;
}

export interface PlayerMatch extends PlayerStatLine {
  id: string;
  date: string;
  competition: string;
  venue: "H" | "A";
  opponent: { name: string; slug: string; logo: string };
  goals_for: number | null;
  goals_against: number | null;
  result: "W" | "D" | "L" | "";
  /** true = started, false = came off the bench, null = not published. */
  started: boolean | null;
}

export interface PlayerProfileResponse {
  player: {
    id: string;
    espn_id: string;
    name: string;
    position: string;
    jersey: string;
    age: number | null;
    date_of_birth: string;
    height: string;
    weight: string;
    nationality: string;
    flag: string;
    photo: string;
    team: { name: string; slug: string; logo: string } | null;
  };
  season: { competitions: (PlayerStatLine & { name: string })[]; totals: PlayerStatLine };
  matches: PlayerMatch[];
  source: string;
  updated_at: string;
}

export async function fetchPlayerProfile(id: string): Promise<PlayerProfileResponse> {
  const res = await fetch(`${API_BASE}/players/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (!res.ok) throw await apiError(res, "Could not load this player");
  return res.json();
}

export async function fetchTeamProfile(slug: string): Promise<TeamProfileResponse> {
  const res = await fetch(`${API_BASE}/teams/${encodeURIComponent(slug)}`, { cache: "no-store" });
  if (!res.ok) throw await apiError(res, "Could not load this team");
  return res.json();
}

export async function fetchGlobalPlayerStats(id: string, started_only: boolean = false, history: string = "last_75"): Promise<PlayerProfileStatsResponse> {
  const query = new URLSearchParams({ started_only: started_only ? "true" : "false", history });
  const res = await fetch(`${API_BASE}/global/player/${encodeURIComponent(id)}/stats?${query.toString()}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch player stats");
  return res.json();
}

export async function fetchGlobalSearch(query: string): Promise<GlobalSearchResponse> {
  const q = encodeURIComponent(query);
  const res = await fetch(`${API_BASE}/global/search?q=${q}`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to execute global search");
  return res.json();
}

export interface LiveNewsItem {
  id: string;
  category: string;
  club: string;
  headline: string;
  summary: string;
  pub_date: string;
  timestamp: string;
  source: string;
  link?: string;
}

export async function fetchLiveNews(): Promise<LiveNewsItem[]> {
  const res = await fetch(`${API_BASE}/news/live`, { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to fetch live news");
  return res.json();
}

export interface LiveClubFormEntry {
  club: string;
  rank: number | null;
  mp: number;
  w: number;
  d: number;
  l: number;
  pts: number;
  ppg: number;
  last5_points: number;
  rating?: number;
}

export interface LiveClubFormResponse {
  home: LiveClubFormEntry | null;
  away: LiveClubFormEntry | null;
  recommended?: {
    home_possession: number;
    home_shots: number;
    away_shots: number;
    home_form_points: number;
    away_form_points: number;
  };
  source: string;
}

export async function fetchLiveClubForm(
  home: string,
  away: string
): Promise<LiveClubFormResponse> {
  const res = await fetch(
    `${API_BASE}/live/club-form?home=${encodeURIComponent(home)}&away=${encodeURIComponent(away)}`,
    { cache: "no-store" }
  );
  if (!res.ok) throw new Error("Failed to fetch live club form");
  return res.json();
}

export interface AlertsLogsResponse {
  subscriptions: {
    subscription_id: string;
    chat_id: string;
    email?: string | null;
    foul_threshold: number;
    player_name: string;
    created_at: string;
  }[];
  dispatches: {
    alert_id: string;
    channel: string;
    status: string;
    chat_id?: string | null;
    recipient?: string | null;
    message: string;
    timestamp: string;
  }[];
}

export async function fetchAlertsLogs(limit: number = 20): Promise<AlertsLogsResponse> {
  const res = await fetch(`${API_BASE}/alerts/logs?limit=${limit}`, {
    cache: "no-store",
    headers: { ...authHeaders() },
  });
  if (!res.ok) throw await apiError(res, "Failed to fetch alerts logs");
  return res.json();
}

export interface AuthResult {
  status: string;
  token: string;
  expires_at: number;
  session: { email: string; name: string; provider: "credentials"; signedInAt: string };
}

export async function registerAccount(payload: {
  email: string;
  password: string;
  name: string;
  remember: boolean;
}): Promise<AuthResult> {
  const res = await fetch(`${API_BASE}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await apiError(res, "Could not create account");
  return res.json();
}

export async function loginAccount(payload: {
  email: string;
  password: string;
  remember: boolean;
}): Promise<AuthResult> {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    if (res.status === 401) throw new ApiError(401, "Incorrect email or password");
    throw await apiError(res, "Sign in failed");
  }
  return res.json();
}

export async function syncFavoriteToggle(item: {
  id: string;
  name: string;
  type: string;
  subtitle: string;
  href: string;
}): Promise<any> {
  const res = await fetch(`${API_BASE}/favorites/toggle`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(item),
  });
  return res.ok ? res.json() : null;
}

export interface PreviewPlayerCard {
  id: string;
  slug: string;
  name: string;
  club: string;
  position: string;
  jersey: string;
  appearances: number;
  goals: number;
  assists: number;
  shots: number;
  shots_on_target: number;
  fouls_committed: number;
  yellow_cards: number;
  form_score: number;
  source: string;
}

export interface PlayerDuel {
  duel_title: string;
  home_player: PreviewPlayerCard;
  away_player: PreviewPlayerCard;
  edge: "home" | "away" | "even";
  summary: string;
}

export interface WhyFactor {
  title: string;
  advantage_team: string;
  detail: string;
}

export interface PitchLineupSlot {
  id: string;
  name: string;
  number: number;
  team: "home" | "away";
  teamName: string;
  position: string;
  zone_label: string;
  base_x: number;
  base_y: number;
  goals: number;
  assists: number;
  shots_on_target: number;
  appearances: number;
  form_score: number;
  heat_weight: number;
  stats: string;
}

export interface MatchPreviewResponse {
  home_team: string;
  away_team: string;
  league: string;
  source: string;
  prediction: MatchPredictResponse;
  club_form: LiveClubFormResponse;
  home_top_players: PreviewPlayerCard[];
  away_top_players: PreviewPlayerCard[];
  home_lineup?: PitchLineupSlot[];
  away_lineup?: PitchLineupSlot[];
  player_duels: PlayerDuel[];
  why_headline: string;
  why_factors: WhyFactor[];
}

export async function fetchLiveMatchPreview(
  home: string,
  away: string,
  league: string = "all"
): Promise<MatchPreviewResponse> {
  const res = await fetch(
    `${API_BASE}/live/match-preview?home=${encodeURIComponent(home)}&away=${encodeURIComponent(away)}&league=${encodeURIComponent(league)}`,
    { cache: "no-store" }
  );
  if (!res.ok) throw new Error("Failed to fetch match preview intelligence");
  return res.json();
}


/* ── User profile ── */

export interface FavoritePlayerRef {
  /** Player id used by /player/[id]: a dataset slug ("bukayo-saka") or an ESPN id ("espn-231050-raphinha"). */
  id: string;
  name: string;
  club: string;
  /** https:// photo URL from the worldwide search, when it had one. */
  photo?: string;
}

export interface UserProfile {
  email: string;
  name: string;
  provider: "credentials";
  signedInAt: string;
  createdAt: string | null;
  bio: string;
  location: string;
  favoriteTeam: string;
  /** Team page slug (/team/[slug]) and crest URL saved with a team picked from the worldwide search. */
  favoriteTeamSlug: string;
  favoriteTeamCrest: string;
  favoritePlayers: FavoritePlayerRef[];
  /** data: URL of the profile photo, or null. */
  avatar: string | null;
  /** Goal alerts for the favourite team and players: on the site, also by email, or off. */
  goalAlerts: GoalAlertMode;
  updatedAt: string | null;
}

export type GoalAlertMode = "site" | "email" | "off";

export interface ProfileResponse {
  profile: UserProfile;
  favorites?: { id: string; name: string; type: "player" | "team"; subtitle: string; href: string }[];
  /** Whether this server can send email (password reset, goal alerts by email). */
  email_available?: boolean;
}

export interface ProfileNewsItem {
  headline: string;
  link: string;
  source: string;
  pub_date: string;
  timestamp: string;
}

export interface ProfileNewsGroup {
  name: string;
  items: ProfileNewsItem[];
  source: "live" | "fallback";
}

export interface ProfileNewsResponse {
  team: ProfileNewsGroup | null;
  players: ProfileNewsGroup[];
}

export function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * fetch() for the profile calls, which are all safe to repeat (reads, or saves that overwrite the
 * same values). A network-level failure (the browser's "Failed to fetch": connection dropped, the
 * free server restarting, a blocked reply) is retried once, then reported in plain words.
 */
async function profileFetch(url: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    await new Promise((resolve) => setTimeout(resolve, 2500));
    try {
      return await fetch(url, init);
    } catch {
      throw new ApiError(
        0,
        "Couldn't reach the server. It may be starting up or restarting; wait a minute and try again."
      );
    }
  }
}

export async function fetchProfile(): Promise<ProfileResponse> {
  const res = await profileFetch(`${API_BASE}/profile`, { cache: "no-store", headers: { ...authHeaders() } });
  if (!res.ok) throw await apiError(res, "Could not load your profile");
  return res.json();
}

export async function updateProfile(payload: {
  name: string;
  bio: string;
  location: string;
  favorite_team: string;
  favorite_team_slug: string;
  favorite_team_crest: string;
  favorite_players: FavoritePlayerRef[];
}): Promise<ProfileResponse> {
  const res = await profileFetch(`${API_BASE}/profile`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await apiError(res, "Could not save your profile");
  return res.json();
}

export async function uploadAvatar(dataUrl: string): Promise<ProfileResponse> {
  const res = await profileFetch(`${API_BASE}/profile/avatar`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ image: dataUrl }),
  });
  if (!res.ok) throw await apiError(res, "Could not upload the photo");
  return res.json();
}

export async function removeAvatar(): Promise<ProfileResponse> {
  const res = await profileFetch(`${API_BASE}/profile/avatar`, { method: "DELETE", headers: { ...authHeaders() } });
  if (!res.ok) throw await apiError(res, "Could not remove the photo");
  return res.json();
}

export async function fetchProfileNews(): Promise<ProfileNewsResponse> {
  const res = await profileFetch(`${API_BASE}/profile/news`, { cache: "no-store", headers: { ...authHeaders() } });
  if (!res.ok) throw await apiError(res, "Could not load your news");
  return res.json();
}

/* ── Account security (change / reset password, delete account) ── */

export async function changePassword(payload: {
  current_password: string;
  new_password: string;
  remember: boolean;
}): Promise<AuthResult> {
  const res = await profileFetch(`${API_BASE}/auth/change-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw await apiError(res, "Could not change your password");
  return res.json();
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const res = await profileFetch(`${API_BASE}/auth/forgot-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!res.ok) throw await apiError(res, "Could not send a reset link");
  return res.json();
}

export async function resetPassword(token: string, new_password: string): Promise<AuthResult> {
  const res = await profileFetch(`${API_BASE}/auth/reset-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token, new_password }),
  });
  if (!res.ok) throw await apiError(res, "Could not reset your password");
  return res.json();
}

export async function deleteAccount(password: string): Promise<void> {
  const res = await profileFetch(`${API_BASE}/auth/delete-account`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ password }),
  });
  if (!res.ok) throw await apiError(res, "Could not delete your account");
}

/* ── Goal alerts and notifications ── */

export interface AppNotification {
  id: number;
  kind: string;
  title: string;
  body: string;
  href: string;
  created_at: string;
  read: boolean;
}

export interface NotificationsResponse {
  notifications: AppNotification[];
  unread: number;
  /** Whether this server can send email (for the "also by email" option). */
  email_available: boolean;
}

export async function fetchNotifications(): Promise<NotificationsResponse> {
  const res = await fetch(`${API_BASE}/notifications`, { cache: "no-store", headers: { ...authHeaders() } });
  if (!res.ok) throw await apiError(res, "Could not load notifications");
  return res.json();
}

export async function markNotificationsRead(): Promise<void> {
  await fetch(`${API_BASE}/notifications/read`, { method: "POST", headers: { ...authHeaders() } });
}

export async function setGoalAlerts(mode: GoalAlertMode): Promise<ProfileResponse> {
  const res = await profileFetch(`${API_BASE}/profile/goal-alerts`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", ...authHeaders() },
    body: JSON.stringify({ mode }),
  });
  if (!res.ok) throw await apiError(res, "Could not save your alert setting");
  return res.json();
}
