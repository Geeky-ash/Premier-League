"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import H2HModal from "@/components/H2HModal";
import LiveScorecardModal from "@/components/LiveScorecardModal";
import MatchPreviewModal from "@/components/MatchPreviewModal";
import {
  fetchGlobalLeagueOverview,
  fetchLiveScoreboard,
  matchStatusLabel,
  LeagueStandingItem,
  LiveScoreboardMatch,
  LiveScoreboardResponse,
} from "@/lib/api";
import { getGlobalClubCrest } from "@/lib/logos";

interface PriorityLeague {
  slug: string;
  code: string;
  name: string;
  badgeClass: string;
  tags: { label: string; category: string }[];
}

interface PitchNode {
  num: string;
  name: string;
  slug: string;
  team: "home" | "away";
  pos: string;
  cx: number;
  cy: number;
  r: number;
  statLine: string;
  highlightStroke?: boolean;
  labelSuffix?: string;
}

interface ShotDot {
  id: string;
  type: "GOAL" | "SAVED" | "WOODWORK";
  player: string;
  team: string;
  minute: string;
  xg: number;
  psxg: number;
  cx: number;
  cy: number;
  r: number;
  fill: string;
  label: string;
}

interface PropInsight {
  player: string;
  slug: string;
  club: string;
  odds: string;
  prop: string;
  hitRate: string;
  avg: string;
}

const PRIORITY_LEAGUES: PriorityLeague[] = [
  {
    slug: "premier-league",
    code: "PL",
    name: "Premier League",
    badgeClass: "bg-primary text-on-primary",
    tags: [
      { label: "Goalscorers", category: "goals" },
      { label: "Shots", category: "shots_on_target" },
      { label: "SoT", category: "shots_on_target" },
      { label: "Tackles", category: "tackles" },
      { label: "Yellows", category: "yellow_cards" },
    ],
  },
  {
    slug: "la-liga",
    code: "LL",
    name: "La Liga",
    badgeClass: "bg-secondary text-on-secondary",
    tags: [
      { label: "Goalscorers", category: "goals" },
      { label: "Shots", category: "shots_on_target" },
      { label: "SoT", category: "shots_on_target" },
      { label: "Yellows", category: "yellow_cards" },
    ],
  },
  {
    slug: "champions-league",
    code: "CL",
    name: "UEFA Champions League",
    badgeClass: "bg-tertiary-container text-on-tertiary",
    tags: [
      { label: "xG Matchup", category: "expected_goals" },
      { label: "Pressing Index", category: "tackles" },
    ],
  },
  {
    slug: "bundesliga",
    code: "BL",
    name: "Bundesliga",
    badgeClass: "bg-on-surface-variant text-surface-container-lowest",
    tags: [
      { label: "Shots", category: "shots_on_target" },
      { label: "Tackles", category: "tackles" },
      { label: "Fouls", category: "fouls_committed" },
    ],
  },
  {
    slug: "serie-a",
    code: "SA",
    name: "Serie A",
    badgeClass: "bg-primary-container text-on-primary-container",
    tags: [
      { label: "Defensive Lines", category: "tackles" },
      { label: "Cards", category: "yellow_cards" },
    ],
  },
  {
    slug: "ligue-1",
    code: "L1",
    name: "Ligue 1",
    badgeClass: "bg-surface-container-high text-on-surface",
    tags: [
      { label: "Carries", category: "assists" },
      { label: "Pass Accuracy", category: "expected_goals" },
    ],
  },
];

const PITCH_NODES: PitchNode[] = [
  { num: "1", name: "Sanchez", slug: "robert-sanchez", team: "home", pos: "GK", cx: 45, cy: 160, r: 10, statLine: "Saves: 4 • Pass Acc: 84%" },
  { num: "3", name: "Cucurella", slug: "marc-cucurella", team: "home", pos: "LB", cx: 105, cy: 65, r: 9, statLine: "Recoveries: 6 • Crosses: 2" },
  { num: "6", name: "Colwill", slug: "levi-colwill", team: "home", pos: "CB", cx: 100, cy: 125, r: 9, statLine: "Prog Passes: 7 • Long: 5/6" },
  { num: "29", name: "Fofana", slug: "wesley-fofana", team: "home", pos: "CB", cx: 100, cy: 195, r: 9, statLine: "Interceptions: 3 • Duels: 7/8" },
  { num: "27", name: "Gusto", slug: "malo-gusto", team: "home", pos: "RB", cx: 105, cy: 255, r: 9, statLine: "Tackles: 4/5 • 9.1 km" },
  { num: "25", name: "Caicedo", slug: "moises-caicedo", team: "home", pos: "DM", cx: 160, cy: 130, r: 9, statLine: "Duels Won: 9 • Tackles: 5" },
  { num: "45", name: "Lavia", slug: "romeo-lavia", team: "home", pos: "CM", cx: 160, cy: 190, r: 9, statLine: "Pass Acc: 91% • Intercepts: 2" },
  { num: "11", name: "Madueke", slug: "noni-madueke", team: "home", pos: "LW", cx: 215, cy: 85, r: 9, statLine: "Take-ons: 3/4 • Shots: 2", highlightStroke: true },
  { num: "20", name: "Palmer", slug: "cole-palmer", team: "home", pos: "AM", cx: 220, cy: 160, r: 10, statLine: "xG: 0.79 • Key Passes: 4", highlightStroke: true, labelSuffix: " ★" },
  { num: "7", name: "Neto", slug: "pedro-neto", team: "home", pos: "RW", cx: 215, cy: 235, r: 9, statLine: "Sprints: 24 • Crosses: 3" },
  { num: "15", name: "Jackson", slug: "nicolas-jackson", team: "home", pos: "ST", cx: 260, cy: 120, r: 9, statLine: "Pressures: 18 • Shots: 3" },
  { num: "22", name: "Raya", slug: "david-raya", team: "away", pos: "GK", cx: 475, cy: 160, r: 10, statLine: "Saves: 3 • Pass Acc: 78%" },
  { num: "4", name: "White", slug: "ben-white", team: "away", pos: "RB", cx: 415, cy: 65, r: 9, statLine: "Recoveries: 5 • Passes: 48" },
  { num: "2", name: "Saliba", slug: "william-saliba", team: "away", pos: "CB", cx: 420, cy: 125, r: 9, statLine: "Duels: 5/5 • Aerials: 4/4" },
  { num: "6", name: "Gabriel", slug: "gabriel-magalhaes", team: "away", pos: "CB", cx: 420, cy: 195, r: 9, statLine: "Clearances: 7" },
  { num: "12", name: "Timber", slug: "jurrien-timber", team: "away", pos: "LB", cx: 415, cy: 255, r: 9, statLine: "Tackles: 3/4 • Seam Gap: 14m" },
  { num: "5", name: "Partey", slug: "thomas-partey", team: "away", pos: "DM", cx: 360, cy: 160, r: 9, statLine: "Pass Acc: 89% • Duels: 6" },
  { num: "41", name: "Rice", slug: "declan-rice", team: "away", pos: "CM", cx: 340, cy: 105, r: 9, statLine: "Prog Runs: 4 • Tackles: 4" },
  { num: "8", name: "Ødegaard", slug: "martin-odegaard", team: "away", pos: "CM", cx: 340, cy: 215, r: 9, statLine: "xG+xA: 0.65 • Key Passes: 5" },
  { num: "7", name: "Saka", slug: "bukayo-saka", team: "away", pos: "RW", cx: 290, cy: 65, r: 10, statLine: "Box Touches: 8 • xT +0.38", highlightStroke: true },
  { num: "11", name: "Martinelli", slug: "gabriel-martinelli", team: "away", pos: "LW", cx: 290, cy: 255, r: 9, statLine: "Fast Breaks: 3" },
  { num: "29", name: "Havertz", slug: "kai-havertz", team: "away", pos: "ST", cx: 295, cy: 160, r: 9, statLine: "Aerial Duels: 6/9" },
];

const SHOT_DOTS: ShotDot[] = [
  { id: "s1", type: "GOAL", player: "Cole Palmer", team: "Chelsea", minute: "45' (P)", xg: 0.79, psxg: 0.94, cx: 255, cy: 42, r: 7, fill: "#003c33", label: "45'" },
  { id: "s2", type: "GOAL", player: "Nicolas Jackson", team: "Chelsea", minute: "12'", xg: 0.42, psxg: 0.76, cx: 65, cy: 95, r: 6, fill: "#003c33", label: "12'" },
  { id: "s3", type: "GOAL", player: "Gabriel Martinelli", team: "Arsenal", minute: "21'", xg: 0.18, psxg: 0.82, cx: 70, cy: 40, r: 6.5, fill: "#a83820", label: "21'" },
  { id: "s4", type: "GOAL", player: "Bukayo Saka", team: "Arsenal", minute: "62'", xg: 0.24, psxg: 0.88, cx: 245, cy: 90, r: 6.5, fill: "#a83820", label: "62'" },
  { id: "s5", type: "SAVED", player: "Bukayo Saka", team: "Arsenal", minute: "28'", xg: 0.16, psxg: 0.31, cx: 180, cy: 75, r: 5, fill: "#001c4d", label: "S" },
  { id: "s6", type: "SAVED", player: "Cole Palmer", team: "Chelsea", minute: "58'", xg: 0.28, psxg: 0.38, cx: 140, cy: 55, r: 5, fill: "#001c4d", label: "S" },
  { id: "s7", type: "WOODWORK", player: "Kai Havertz", team: "Arsenal", minute: "69'", xg: 0.35, psxg: 0.52, cx: 164, cy: 25, r: 6, fill: "#707976", label: "69' BAR" },
];

const PROP_INSIGHTS: PropInsight[] = [
  {
    player: "Cole Palmer",
    slug: "cole-palmer",
    club: "Chelsea",
    odds: "1.95x",
    prop: "1+ Shots on Target & 2+ Key Passes",
    hitRate: "8 / 10 MATCHES (80%)",
    avg: "Avg: 2.3 SoT / 90",
  },
  {
    player: "Bukayo Saka",
    slug: "bukayo-saka",
    club: "Arsenal",
    odds: "2.10x",
    prop: "Over 0.5 Goals or Assists vs Big 6",
    hitRate: "7 / 10 MATCHES (70%)",
    avg: "xG+xA: 0.72 / 90",
  },
  {
    player: "Moisés Caicedo",
    slug: "moises-caicedo",
    club: "Chelsea",
    odds: "2.45x",
    prop: "2+ Fouls Committed in High Tempo Fixture",
    hitRate: "6 / 10 MATCHES (60%)",
    avg: "Referee Index: 6.8/10",
  },
];

function formatDateYMD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildDayTabs(): { iso: string; label: string }[] {
  const now = new Date();
  const dayNames = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
  const tabs: { iso: string; label: string }[] = [];
  for (let offset = -3; offset <= 3; offset++) {
    const dt = new Date(now);
    dt.setDate(now.getDate() + offset);
    const iso = formatDateYMD(dt);
    const dd = String(dt.getDate()).padStart(2, "0");
    let label = `${dayNames[dt.getDay()]} ${dd}`;
    if (offset === -1) label = `YEST ${dd}`;
    if (offset === 0) label = `TODAY ${dd}`;
    if (offset === 1) label = `TOMO ${dd}`;
    tabs.push({ iso, label });
  }
  return tabs;
}

export default function MatchdayHub() {
  const router = useRouter();
  const dayTabs = useMemo(() => buildDayTabs(), []);
  const todayIso = dayTabs[3]?.iso || formatDateYMD(new Date());

  const [selectedDate, setSelectedDate] = useState<string>(todayIso);
  const [selectedFilter, setSelectedFilter] = useState<"ALL" | "LIVE" | "UPCOMING" | "COMPLETED">("ALL");
  const [leagueFilter, setLeagueFilter] = useState<string>("all");
  const [selectedStandingsLeague, setSelectedStandingsLeague] = useState<string>("premier-league");

  const [scoreboard, setScoreboard] = useState<LiveScoreboardResponse | null>(null);
  const [loadingScoreboard, setLoadingScoreboard] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [feedVersion, setFeedVersion] = useState<number>(0);

  const [standings, setStandings] = useState<LeagueStandingItem[]>([]);
  const [standingsLeagueLabel, setStandingsLeagueLabel] = useState("Premier League Live");

  const [activeScorecardMatch, setActiveScorecardMatch] = useState<LiveScoreboardMatch | null>(null);
  const [previewMatch, setPreviewMatch] = useState<LiveScoreboardMatch | null>(null);
  const [h2hTeams, setH2hTeams] = useState<{ home: string; away: string } | null>(null);

  const [showPitchModule, setShowPitchModule] = useState(false);
  const [selectedPitchPlayer, setSelectedPitchPlayer] = useState<PitchNode | null>(null);
  const [shotFilter, setShotFilter] = useState<"ALL" | "GOAL" | "SAVED" | "WOODWORK">("ALL");
  const [selectedShot, setSelectedShot] = useState<ShotDot | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Only the newest scoreboard request may update state, so a slow response for a
  // previously selected day can never overwrite the day the user is looking at now.
  const scoreboardRequestId = useRef(0);
  const loadScoreboard = useCallback(
    async (dateIso: string, leagueSlug: string) => {
      const requestId = ++scoreboardRequestId.current;
      setLoadingScoreboard(true);
      try {
        const res = await fetchLiveScoreboard(dateIso, leagueSlug);
        if (requestId === scoreboardRequestId.current) setScoreboard(res);
      } catch {
        // leave current or empty state gracefully
      } finally {
        if (requestId === scoreboardRequestId.current) setLoadingScoreboard(false);
      }
    },
    []
  );

  const loadStandings = useCallback(async (slug: string) => {
    try {
      const res = await fetchGlobalLeagueOverview(slug);
      if (res && Array.isArray(res.standings) && res.standings.length > 0) {
        setStandings(res.standings.slice(0, 6));
        setStandingsLeagueLabel(`${res.league.name} Live`);
      }
    } catch {
      // handled cleanly
    }
  }, []);

  useEffect(() => {
    loadScoreboard(selectedDate, leagueFilter);
  }, [selectedDate, leagueFilter, loadScoreboard]);

  // Auto-poll live scores every 25s when viewing Today's slate
  useEffect(() => {
    if (selectedDate !== todayIso) return;
    const timer = setInterval(() => {
      loadScoreboard(selectedDate, leagueFilter);
    }, 25000);
    return () => clearInterval(timer);
  }, [selectedDate, todayIso, leagueFilter, loadScoreboard]);

  useEffect(() => {
    loadStandings(selectedStandingsLeague);
  }, [selectedStandingsLeague, loadStandings]);

  const handleRefreshFeed = async () => {
    setRefreshing(true);
    await Promise.all([
      loadScoreboard(selectedDate, leagueFilter),
      loadStandings(selectedStandingsLeague),
    ]);
    setFeedVersion((v) => v + 1);
    setTimeout(() => setRefreshing(false), 350);
  };

  const handleExportProps = () => {
    const headers = "Player,Club,Prop Market,Decimal Odds,Hit Rate,Season Average\n";
    const rows = PROP_INSIGHTS.map(
      (p) => `"${p.player}","${p.club}","${p.prop}",${p.odds},"${p.hitRate}","${p.avg}"`
    ).join("\n");
    const blob = new Blob([headers + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "playerstats_h2h_prop_index_2026.csv";
    link.click();
    URL.revokeObjectURL(url);
    setExportNotice("Exported playerstats_h2h_prop_index_2026.csv");
    setTimeout(() => setExportNotice(null), 3500);
  };

  const allMatches = useMemo(() => scoreboard?.matches || [], [scoreboard]);

  const filteredMatches = useMemo(() => {
    return allMatches.filter((m) => {
      if (selectedFilter === "LIVE") return m.status_state === "live";
      if (selectedFilter === "UPCOMING") return m.status_state === "upcoming";
      if (selectedFilter === "COMPLETED") return m.status_state === "completed";
      return true;
    });
  }, [allMatches, selectedFilter]);

  // Group filtered matches by competition
  const groupedCompetitions = useMemo(() => {
    const map = new Map<
      string,
      {
        league_slug: string;
        league_name: string;
        flag: string;
        crest: string;
        matches: LiveScoreboardMatch[];
      }
    >();
    for (const m of filteredMatches) {
      if (!map.has(m.league_slug)) {
        map.set(m.league_slug, {
          league_slug: m.league_slug,
          league_name: m.league_name,
          flag: m.flag,
          crest: m.crest,
          matches: [],
        });
      }
      map.get(m.league_slug)!.matches.push(m);
    }
    return Array.from(map.values());
  }, [filteredMatches]);

  const featuredMatch = filteredMatches[0] || null;
  const visibleShots = SHOT_DOTS.filter((s) =>
    shotFilter === "ALL" ? true : s.type === shotFilter
  );

  const liveCountsByLeague = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of allMatches) {
      if (m.status_state === "live") {
        counts[m.league_slug] = (counts[m.league_slug] || 0) + 1;
      }
    }
    return counts;
  }, [allMatches]);

  const filterPills: { id: "ALL" | "LIVE" | "UPCOMING" | "COMPLETED"; label: string }[] = [
    { id: "ALL", label: `ALL MATCHES (${scoreboard?.total_matches ?? allMatches.length})` },
    { id: "LIVE", label: `LIVE (${scoreboard?.live_count ?? 0})` },
    { id: "UPCOMING", label: `UPCOMING (${scoreboard?.upcoming_count ?? 0})` },
    { id: "COMPLETED", label: `COMPLETED (${scoreboard?.completed_count ?? 0})` },
  ];

  const activeLeagueObj =
    PRIORITY_LEAGUES.find((l) => l.slug === selectedStandingsLeague) || PRIORITY_LEAGUES[0];

  return (
    <div className="w-full">
      <div className="flex flex-col w-full">
        {/* ── Top Workspace Bar ── */}
        <div className="px-margin-desktop py-space-md bg-surface-container-lowest shadow-sm flex flex-col gap-space-sm">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-sm">
            <div className="flex flex-col">
              <div className="flex items-center gap-space-xs font-label-xs text-label-xs uppercase tracking-wider text-outline flex-wrap">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    scoreboard?.source === "espn_live" ? "bg-cohere-deep-green animate-pulse" : "bg-secondary"
                  }`}
                />
                <span>
                  {scoreboard?.source === "espn_live"
                    ? "LIVE SCOREBOARD • REAL-TIME TELEMETRY"
                    : "MATCHDAY SCOREBOARD FEED"}
                  {" • "}
                  {selectedDate}
                  {feedVersion > 0 ? ` • SYNC #${feedVersion}` : ""}
                </span>
              </div>
              <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight mt-0.5">
                Live Matchday Scoreboard &amp; Fixtures Hub
              </h1>
            </div>

            <div className="flex items-center gap-space-sm self-start md:self-auto flex-wrap">
              <label className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-surface-container border border-outline-variant text-xs font-mono text-on-surface cursor-pointer">
                <span className="text-[10px] font-bold text-outline uppercase">History Date:</span>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => {
                    if (e.target.value) setSelectedDate(e.target.value);
                  }}
                  className="bg-transparent text-xs font-mono font-bold text-primary outline-none cursor-pointer"
                />
              </label>

              <button
                className="h-9 px-space-md rounded bg-primary text-on-primary font-label-lg text-label-lg flex items-center gap-1.5 shadow-sm hover:bg-primary-container transition-colors cursor-pointer"
                type="button"
                onClick={handleRefreshFeed}
              >
                <span
                  className={`material-symbols-outlined text-[16px] ${
                    refreshing || loadingScoreboard ? "animate-spin" : ""
                  }`}
                >
                  sync
                </span>{" "}
                {refreshing ? "Syncing..." : "Refresh Feed"}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-space-xs">
            {/* Dynamic Day Selector Pills (Yesterday / Today / Tomorrow / Window) */}
            <div className="flex items-center gap-space-xs font-label-sm text-label-sm overflow-x-auto pb-1">
              {dayTabs.map((tab) => {
                const active = selectedDate === tab.iso;
                return (
                  <button
                    key={tab.iso}
                    type="button"
                    onClick={() => setSelectedDate(tab.iso)}
                    className={`px-space-md py-1.5 rounded transition-colors relative shrink-0 cursor-pointer ${
                      active
                        ? "bg-surface-container text-primary font-bold shadow-sm"
                        : "text-on-surface-variant hover:bg-surface-container"
                    }`}
                  >
                    {tab.label}
                    {active && (
                      <span className="absolute bottom-0 left-2 right-2 h-0.5 bg-secondary-container rounded-full" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Dynamic Status Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5">
              {filterPills.map((pill) => {
                const active = selectedFilter === pill.id;
                const isLivePill = pill.id === "LIVE";
                return (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setSelectedFilter(pill.id)}
                    className={`px-3 py-1 rounded font-label-xs text-label-xs transition-colors flex items-center gap-1 cursor-pointer ${
                      active
                        ? "bg-primary text-on-primary font-semibold shadow-sm"
                        : isLivePill && (scoreboard?.live_count || 0) > 0
                        ? "bg-surface-container text-secondary font-semibold hover:bg-secondary-fixed"
                        : "bg-surface-container text-on-surface-variant hover:bg-surface-container-high"
                    }`}
                  >
                    {isLivePill && (scoreboard?.live_count || 0) > 0 && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full animate-ping ${
                          active ? "bg-secondary-fixed" : "bg-secondary"
                        }`}
                      />
                    )}
                    <span>{pill.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── 3-Column Live Scoreboard & Telemetry Workspace ── */}
        <div className="w-full px-margin-desktop py-space-md grid grid-cols-1 lg:grid-cols-12 gap-space-md">
          {/* LEFT COLUMN: Priority Leagues + Telemetry Syndicate */}
          <aside className="lg:col-span-3 flex flex-col gap-space-sm">
            <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm flex flex-col gap-space-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label-xs text-label-xs uppercase font-bold tracking-wider text-outline">
                  LEAGUE FILTER
                </span>
                <div className="flex items-center gap-2">
                  {leagueFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => setLeagueFilter("all")}
                      className="font-label-xs text-primary font-bold hover:underline"
                    >
                      Show All
                    </button>
                  )}
                  <Link
                    href={`/league/${activeLeagueObj.slug}`}
                    className="font-label-xs text-label-xs text-secondary-container font-semibold hover:underline"
                  >
                    OPEN TABLE →
                  </Link>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                {PRIORITY_LEAGUES.map((league) => {
                  const isFiltered = leagueFilter === league.slug;
                  const liveCount = liveCountsByLeague[league.slug] || 0;
                  return (
                    <div
                      key={league.slug}
                      onClick={() => {
                        setSelectedStandingsLeague(league.slug);
                        setLeagueFilter(isFiltered ? "all" : league.slug);
                      }}
                      className={`p-space-sm rounded transition-all cursor-pointer flex flex-col gap-1.5 border ${
                        isFiltered
                          ? "bg-surface-container-low border-primary shadow-2xs"
                          : selectedStandingsLeague === league.slug
                          ? "bg-surface-container-low border-outline-variant shadow-2xs"
                          : "bg-surface-container-lowest border-transparent hover:bg-surface-container"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div
                            className={`w-6 h-6 rounded flex items-center justify-center font-headline-sm text-xs font-bold ${league.badgeClass}`}
                          >
                            {league.code}
                          </div>
                          <span className="font-headline-sm text-headline-sm text-on-surface text-sm font-semibold">
                            {league.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={
                              liveCount > 0
                                ? "font-label-xs text-label-xs px-1.5 py-0.5 rounded bg-secondary-fixed text-on-secondary-fixed font-bold"
                                : "font-label-xs text-label-xs text-outline font-medium"
                            }
                          >
                            {liveCount > 0 ? `${liveCount} LIVE` : isFiltered ? "FILTERED" : "TABLE"}
                          </span>
                          <Link
                            href={`/league/${league.slug}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-outline hover:text-primary transition-colors"
                            title={`Open ${league.name} full overview`}
                          >
                            <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                          </Link>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1">
                        {league.tags.map((tag) => (
                          <Link
                            key={tag.label}
                            href={`/leaderboards?category=${encodeURIComponent(tag.category)}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-label-xs text-label-xs px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant transition-colors hover:bg-primary hover:text-on-primary"
                          >
                            {tag.label}
                          </Link>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Dark Telemetry Syndicate Card */}
            <div className="bg-primary text-on-primary p-space-md rounded-lg shadow-sm flex flex-col gap-2 relative overflow-hidden">
              <div className="flex items-center justify-between">
                <span className="font-label-xs text-label-xs uppercase tracking-widest text-primary-fixed-dim">
                  TELEMETRY SYNDICATE
                </span>
                <span className="w-2 h-2 rounded-full bg-secondary-container animate-pulse" />
              </div>
              <p className="font-headline-sm text-headline-sm text-sm text-surface-bright">
                Live Expected Threat (xT) Vectoring Online
              </p>
              <p className="font-body-sm text-body-sm text-primary-fixed-dim">
                Real-time global scoreboard sync paired with touchline tactical simulation.
              </p>
              <Link
                href="/dugout"
                className="mt-2 pt-2 bg-primary-container p-2 rounded flex items-center justify-between font-label-xs text-label-xs hover:opacity-90 transition-opacity"
              >
                <span className="text-surface-bright">OPEN DUGOUT TABLET</span>
                <span className="font-bold text-secondary-fixed">
                  {(8912 + feedVersion * 17).toLocaleString()} PKT/S
                </span>
              </Link>
            </div>
          </aside>

          {/* CENTER COLUMN: Real Live Scoreboard & Historical Match Cards */}
          <section className="lg:col-span-5 flex flex-col gap-space-md">
            {loadingScoreboard && !scoreboard ? (
              <div className="bg-surface-container-lowest rounded-lg p-12 text-center border border-outline-variant font-mono text-xs text-outline animate-pulse">
                Loading real-time scoreboard &amp; matchday slate for {selectedDate}...
              </div>
            ) : filteredMatches.length === 0 ? (
              <div className="bg-surface-container-lowest rounded-lg p-10 text-center border border-outline-variant space-y-3">
                <div className="font-headline-sm text-base font-bold text-on-surface">
                  No {selectedFilter !== "ALL" ? selectedFilter.toLowerCase() : ""} matches found on {selectedDate}
                  {leagueFilter !== "all" ? ` for ${activeLeagueObj.name}` : ""}
                </div>
                <p className="text-xs text-outline font-mono">
                  Switch filters, pick another date (yesterday / tomorrow / weekend), or reset league filtering.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFilter("ALL");
                      setLeagueFilter("all");
                    }}
                    className="button-pill-outline text-xs"
                  >
                    Show All Matches
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Featured Top Match Scorecard */}
                {featuredMatch && (
                  <article className="bg-surface-container-lowest rounded-lg p-space-md shadow-sm flex flex-col gap-space-md border border-outline-variant">
                    <div className="flex items-center justify-between pb-space-xs flex-wrap gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div
                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border ${
                            featuredMatch.status_state === "live"
                              ? "bg-secondary-container/10 border-secondary-container/30 text-secondary-container"
                              : featuredMatch.status_state === "completed"
                              ? "bg-[#edfce9] border-[#003c33]/20 text-[#003c33]"
                              : "bg-surface-container border-outline-variant text-on-surface-variant"
                          }`}
                        >
                          {featuredMatch.status_state === "live" && (
                            <span className="w-2 h-2 rounded-full bg-secondary-container animate-pulse" />
                          )}
                          <span className="font-label-md text-label-md font-bold tracking-tight">
                            {matchStatusLabel(featuredMatch)}
                          </span>
                        </div>
                        <span className="font-label-xs text-label-xs text-outline uppercase font-semibold">
                          {featuredMatch.league_name}
                        </span>
                        {(featuredMatch.yellow_cards > 0 || featuredMatch.red_cards > 0) && (
                          <div className="flex items-center gap-1">
                            <span className="px-1.5 py-0.5 rounded bg-[#ffc107] text-[#1b1b20] font-label-xs text-[10px] font-bold">
                              🟨 {featuredMatch.yellow_cards}
                            </span>
                            {featuredMatch.red_cards > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-[#ba1a1a] text-white font-label-xs text-[10px] font-bold">
                                🟥 {featuredMatch.red_cards}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewMatch(featuredMatch)}
                          className={`border font-label-xs text-xs px-3 py-1 rounded-full cursor-pointer transition-colors font-bold ${
                            featuredMatch.status_state === "upcoming"
                              ? "bg-[#ff7759] text-white border-[#ff7759] hover:opacity-90"
                              : "bg-white text-primary border-outline-variant hover:bg-surface-container"
                          }`}
                        >
                          [ ✨ AI MATCH PREDICTOR ]
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveScorecardMatch(featuredMatch)}
                          className="border font-label-xs text-xs px-3 py-1 rounded-full cursor-pointer transition-colors font-bold bg-[#edfce9] text-[#003c33] border-[#003c33]/20 hover:bg-[#d8f5d2]"
                        >
                          [ SCORECARD &amp; LINEUPS ↗ ]
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-7 items-center gap-2">
                      <Link
                        href={`/team/${featuredMatch.home_team.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                        className="col-span-3 flex items-center gap-3 group min-w-0"
                      >
                        <div className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center shrink-0 border border-outline-variant p-1.5">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={featuredMatch.home_logo || getGlobalClubCrest(featuredMatch.home_team)}
                            alt={featuredMatch.home_team}
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="font-headline-sm text-headline-sm truncate text-on-surface group-hover:text-primary transition-colors">
                            {featuredMatch.home_team}
                          </span>
                          <span className="font-label-xs text-label-xs text-outline truncate">
                            {featuredMatch.home_abbr} • HOME
                          </span>
                        </div>
                      </Link>

                      <div className="col-span-1 flex flex-col items-center justify-center">
                        {featuredMatch.home_score !== null && featuredMatch.away_score !== null ? (
                          <div className="font-display-lg text-display-lg font-bold text-on-surface leading-none flex items-center gap-1">
                            <span>{featuredMatch.home_score}</span>
                            <span className="text-outline-variant font-light">–</span>
                            <span>{featuredMatch.away_score}</span>
                          </div>
                        ) : (
                          <span className="font-label-md font-bold text-secondary">VS</span>
                        )}
                      </div>

                      <Link
                        href={`/team/${featuredMatch.away_team.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                        className="col-span-3 flex items-center justify-end gap-3 text-right group min-w-0"
                      >
                        <div className="flex flex-col min-w-0">
                          <span className="font-headline-sm text-headline-sm truncate text-on-surface group-hover:text-secondary transition-colors">
                            {featuredMatch.away_team}
                          </span>
                          <span className="font-label-xs text-label-xs text-outline truncate">
                            {featuredMatch.away_abbr} • AWAY
                          </span>
                        </div>
                        <div className="w-10 h-10 rounded-full bg-surface-container flex items-center justify-center shrink-0 border border-outline-variant p-1.5">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={featuredMatch.away_logo || getGlobalClubCrest(featuredMatch.away_team)}
                            alt={featuredMatch.away_team}
                            className="w-full h-full object-contain"
                          />
                        </div>
                      </Link>
                    </div>

                    {/* Real Goalscorers Strip */}
                    {featuredMatch.goals && featuredMatch.goals.length > 0 && (
                      <div className="grid grid-cols-2 gap-space-sm p-space-sm bg-surface-container-low rounded border border-outline-variant/40 font-label-xs text-label-xs text-on-surface-variant">
                        <div className="flex flex-col gap-1">
                          {featuredMatch.goals
                            .filter((g) => g.side === "home")
                            .map((g, i) => (
                              <span key={i}>
                                ⚽ {g.player} {g.clock}
                              </span>
                            ))}
                        </div>
                        <div className="flex flex-col gap-1 text-right">
                          {featuredMatch.goals
                            .filter((g) => g.side === "away")
                            .map((g, i) => (
                              <span key={i}>
                                ⚽ {g.player} {g.clock}
                              </span>
                            ))}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-outline flex-wrap">
                      <span>Venue: {featuredMatch.venue}</span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setH2hTeams({
                              home: featuredMatch.home_team,
                              away: featuredMatch.away_team,
                            })
                          }
                          className="font-bold text-primary hover:text-secondary transition-colors cursor-pointer"
                        >
                          H2H STATS ↗
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowPitchModule(!showPitchModule)}
                          className="font-bold text-secondary hover:underline cursor-pointer"
                        >
                          {showPitchModule ? "HIDE PITCH BOARD" : "11V11 TACTICAL BOARD"}
                        </button>
                      </div>
                    </div>

                    {/* Optional Collapsible 11v11 Tactical Pitch Visualizer */}
                    {showPitchModule && (
                      <div className="flex flex-col gap-2 p-space-sm bg-surface-container-low rounded border border-outline-variant/40 animate-slide-up">
                        <div className="flex items-center justify-between">
                          <span className="font-headline-sm text-xs font-bold text-on-surface">
                            11v11 Tactical Pitch Visualizer
                          </span>
                          <Link
                            href="/dugout"
                            className="font-label-xs text-[10px] px-1.5 py-0.5 rounded bg-primary text-on-primary font-bold hover:opacity-90"
                          >
                            DUGOUT ↗
                          </Link>
                        </div>
                        <div className="relative w-full rounded overflow-hidden bg-[#eeece7] border border-[#d9d9dd] shadow-inner">
                          <svg className="w-full h-auto block select-none" viewBox="0 0 520 320">
                            <rect fill="#eeece7" height="320" width="520" />
                            <rect fill="none" height="280" stroke="#d9d9dd" strokeWidth="1.5" width="480" x="20" y="20" />
                            <line stroke="#d9d9dd" strokeWidth="1.5" x1="260" x2="260" y1="20" y2="300" />
                            <circle cx="260" cy="160" fill="none" r="45" stroke="#d9d9dd" strokeWidth="1.5" />
                            {PITCH_NODES.map((node) => {
                              const isSelected = selectedPitchPlayer?.name === node.name;
                              const fill = node.team === "home" ? "#00241e" : "#a83820";
                              return (
                                <g
                                  key={`${node.team}-${node.num}-${node.name}`}
                                  onClick={() => setSelectedPitchPlayer(node)}
                                  className="cursor-pointer"
                                >
                                  <circle
                                    cx={node.cx}
                                    cy={node.cy}
                                    fill={fill}
                                    r={isSelected ? node.r + 2 : node.r}
                                    stroke={isSelected ? "#1863dc" : "#ffffff"}
                                    strokeWidth={1.5}
                                  />
                                  <text
                                    fill="#ffffff"
                                    fontFamily="Space Mono"
                                    fontSize="7.5"
                                    fontWeight="bold"
                                    textAnchor="middle"
                                    y={node.cy + 3}
                                    x={node.cx}
                                  >
                                    {node.num}
                                  </text>
                                </g>
                              );
                            })}
                          </svg>
                        </div>
                        {selectedPitchPlayer && (
                          <div className="flex items-center justify-between p-2 rounded bg-white border border-outline-variant text-[11px] font-mono">
                            <span>
                              #{selectedPitchPlayer.num} {selectedPitchPlayer.name} — {selectedPitchPlayer.statLine}
                            </span>
                            <Link href={`/player/${selectedPitchPlayer.slug}`} className="text-secondary font-bold">
                              Dossier →
                            </Link>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                )}

                {/* Complete Competition-Grouped Real Scoreboard Cards */}
                <div className="space-y-4">
                  {groupedCompetitions.map((group) => (
                    <div
                      key={group.league_slug}
                      className="bg-surface-container-lowest rounded-lg shadow-sm border border-outline-variant overflow-hidden"
                    >
                      <div className="px-4 py-2.5 bg-surface-container-low border-b border-outline-variant flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span>{group.flag}</span>
                          <span className="font-mono text-xs font-bold uppercase tracking-wider text-on-surface">
                            {group.league_name}
                          </span>
                        </div>
                        <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-white border border-outline-variant text-outline">
                          {group.matches.length} MATCH{group.matches.length === 1 ? "" : "ES"}
                        </span>
                      </div>

                      <div className="divide-y divide-outline-variant/60">
                        {group.matches.map((m) => (
                          <div
                            key={m.id}
                            className="p-3.5 hover:bg-surface-container-low/60 transition-colors flex flex-col gap-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                                  m.status_state === "live"
                                    ? "bg-secondary text-white animate-pulse"
                                    : m.status_state === "completed"
                                    ? "bg-cohere-deep-green text-white"
                                    : "bg-surface-container text-outline"
                                }`}
                              >
                                {matchStatusLabel(m)}
                              </span>

                              <div className="flex items-center gap-2 text-[10px] font-mono">
                                {m.yellow_cards > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#ffc107]/30 text-on-surface font-bold">
                                    🟨 {m.yellow_cards}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setPreviewMatch(m);
                                  }}
                                  className={`px-2.5 py-0.5 rounded-full font-bold transition-colors cursor-pointer ${
                                    m.status_state === "upcoming"
                                      ? "bg-[#ff7759] text-white hover:opacity-90"
                                      : "bg-white border border-outline-variant text-primary hover:bg-surface-container"
                                  }`}
                                >
                                  ✨ AI Predict
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setH2hTeams({ home: m.home_team, away: m.away_team })}
                                  className="text-outline hover:text-primary font-bold cursor-pointer"
                                >
                                  H2H
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setActiveScorecardMatch(m)}
                                  className="px-2.5 py-0.5 rounded-full bg-surface-container hover:bg-primary hover:text-white text-primary font-bold transition-colors cursor-pointer"
                                >
                                  Scorecard →
                                </button>
                              </div>
                            </div>

                            <div
                              onClick={() => setActiveScorecardMatch(m)}
                              className="grid grid-cols-7 items-center gap-2 cursor-pointer"
                            >
                              <div className="col-span-3 flex items-center gap-2 min-w-0">
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={m.home_logo || getGlobalClubCrest(m.home_team)}
                                  alt={m.home_team}
                                  className="w-6 h-6 object-contain shrink-0"
                                />
                                <span className="text-xs sm:text-sm font-bold text-on-surface truncate">
                                  {m.home_team}
                                </span>
                              </div>

                              <div className="col-span-1 flex items-center justify-center">
                                {m.home_score !== null && m.away_score !== null ? (
                                  <span className="font-mono text-sm font-bold text-primary bg-surface-container px-2 py-0.5 rounded">
                                    {m.home_score}–{m.away_score}
                                  </span>
                                ) : (
                                  <span className="font-mono text-xs font-bold text-outline">vs</span>
                                )}
                              </div>

                              <div className="col-span-3 flex items-center justify-end gap-2 text-right min-w-0">
                                <span className="text-xs sm:text-sm font-bold text-on-surface truncate">
                                  {m.away_team}
                                </span>
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={m.away_logo || getGlobalClubCrest(m.away_team)}
                                  alt={m.away_team}
                                  className="w-6 h-6 object-contain shrink-0"
                                />
                              </div>
                            </div>

                            {m.goals && m.goals.length > 0 && (
                              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] font-mono text-outline">
                                {m.goals.slice(0, 4).map((g, gi) => (
                                  <span key={gi}>
                                    ⚽ {g.player} {g.clock}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          {/* RIGHT COLUMN: Goal Frame Shot Map, Live Standings, H2H Props */}
          <aside className="lg:col-span-4 flex flex-col gap-space-md">
            {/* Goal Frame Shot Map */}
            <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm flex flex-col gap-space-sm border border-outline-variant">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[16px] text-primary">
                    sports_soccer
                  </span>
                  <span className="font-headline-sm text-headline-sm text-sm font-bold text-on-surface">
                    Goal Frame Shot Map
                  </span>
                </div>
                <span className="font-label-xs text-label-xs px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-medium">
                  POST &amp; CROSSBAR VECTOR
                </span>
              </div>

              <div className="relative w-full rounded bg-[#eeece7] p-2 flex flex-col items-center justify-center border border-[#d9d9dd]">
                <svg className="w-full h-36 select-none" viewBox="0 0 320 140">
                  <rect fill="none" height="90" stroke="#1b1b20" strokeWidth="3" width="240" x="40" y="25" />
                  <line stroke="#c0c8c5" strokeWidth="1.5" x1="20" x2="300" y1="115" y2="115" />
                  {visibleShots.map((shot) => {
                    const isActive = selectedShot?.id === shot.id;
                    return (
                      <g
                        key={shot.id}
                        onClick={() => setSelectedShot(shot)}
                        className="cursor-pointer"
                      >
                        <circle
                          cx={shot.cx}
                          cy={shot.cy}
                          fill={shot.fill}
                          r={isActive ? shot.r + 2 : shot.r}
                          stroke="#ffffff"
                          strokeWidth={1.5}
                        />
                        <text
                          fill={shot.type === "GOAL" ? shot.fill : "#404946"}
                          fontFamily="Space Mono"
                          fontSize="7"
                          fontWeight="bold"
                          textAnchor="middle"
                          x={shot.cx}
                          y={shot.cy - 9}
                        >
                          {shot.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>

                {selectedShot ? (
                  <div className="w-full mt-2 p-2 rounded bg-white border border-outline-variant text-[10px] font-mono flex items-center justify-between">
                    <div>
                      <span className="font-bold text-primary">
                        {selectedShot.player} ({selectedShot.minute})
                      </span>
                      <span className="text-outline ml-2">
                        xG: {selectedShot.xg} • PSxG: {selectedShot.psxg}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedShot(null)}
                      className="text-secondary font-bold hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                ) : (
                  <div className="w-full flex items-center justify-between text-[10px] font-label-xs text-outline pt-2 mt-1 px-1">
                    {(["ALL", "GOAL", "SAVED", "WOODWORK"] as const).map((kind) => (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => setShotFilter(kind)}
                        className={`px-1.5 py-0.5 rounded font-bold cursor-pointer ${
                          shotFilter === kind
                            ? "bg-primary text-on-primary"
                            : "hover:text-on-surface"
                        }`}
                      >
                        {kind}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Live Standings Table (Real ESPN Tables) */}
            <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm flex flex-col gap-space-sm">
              <div className="flex items-center justify-between">
                <span className="font-headline-sm text-headline-sm text-sm font-bold text-on-surface">
                  Live Standings ({standingsLeagueLabel})
                </span>
                <Link
                  href={`/league/${selectedStandingsLeague}`}
                  className="font-label-xs text-label-xs px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-medium hover:bg-primary hover:text-on-primary transition-colors"
                >
                  LIVE PTS ↗
                </Link>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left font-label-xs text-label-xs">
                  <thead>
                    <tr className="text-outline border-b-0 pb-1">
                      <th className="py-1">#</th>
                      <th className="py-1">Club</th>
                      <th className="py-1 text-center">PL</th>
                      <th className="py-1 text-center">W</th>
                      <th className="py-1 text-center">D</th>
                      <th className="py-1 text-center">L</th>
                      <th className="py-1 text-right font-bold text-on-surface">PTS</th>
                    </tr>
                  </thead>
                  <tbody className="text-on-surface">
                    {standings.map((row) => (
                      <tr
                        key={row.slug}
                        onClick={() => router.push(`/team/${row.slug}`)}
                        className="hover:bg-surface-container-low transition-colors cursor-pointer"
                      >
                        <td className="py-1.5 font-bold">{row.rank}</td>
                        <td className="py-1.5 font-semibold text-primary hover:underline">
                          {row.club}
                        </td>
                        <td className="py-1.5 text-center text-outline">{row.mp}</td>
                        <td className="py-1.5 text-center">{row.w}</td>
                        <td className="py-1.5 text-center">{row.d}</td>
                        <td className="py-1.5 text-center">{row.l}</td>
                        <td className="py-1.5 text-right font-bold text-primary">
                          {row.pts}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* H2H Prop Insights */}
            <div className="bg-surface-container-lowest p-space-md rounded-lg shadow-sm flex flex-col gap-space-sm">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <span className="font-headline-sm text-headline-sm text-sm font-bold text-on-surface">
                    H2H Prop Insights
                  </span>
                  <span className="font-label-xs text-label-xs px-2 py-0.5 rounded bg-primary text-on-primary font-bold">
                    94% CONF
                  </span>
                </div>
                <span className="font-label-xs text-label-xs text-outline">OPTA TIER-1</span>
              </div>
              <div className="flex flex-col gap-2">
                {PROP_INSIGHTS.map((item) => (
                  <Link
                    key={item.slug}
                    href={`/player/${item.slug}`}
                    className="p-space-sm rounded bg-surface-container-low hover:bg-surface-container transition-colors flex flex-col gap-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-label-sm text-label-sm font-bold text-on-surface">
                        {item.player} • {item.club}
                      </span>
                      <span className="font-label-sm text-label-sm font-bold text-primary">
                        {item.odds}
                      </span>
                    </div>
                    <p className="font-body-sm text-body-sm text-xs text-on-surface-variant">
                      {item.prop}
                    </p>
                    <div className="flex items-center justify-between pt-1 font-label-xs text-label-xs">
                      <span className="text-secondary font-bold">{item.hitRate}</span>
                      <span className="text-outline">{item.avg}</span>
                    </div>
                  </Link>
                ))}
              </div>
              {exportNotice && (
                <div className="p-2 rounded bg-[#edfce9] text-[#003c33] text-[11px] font-mono text-center">
                  {exportNotice}
                </div>
              )}
              <button
                className="w-full py-1.5 rounded bg-surface-container text-on-surface font-label-xs text-label-xs font-semibold hover:bg-primary hover:text-on-primary transition-colors cursor-pointer"
                type="button"
                onClick={handleExportProps}
              >
                EXPORT COMPLETE PROP INDEX →
              </button>
            </div>
          </aside>
        </div>
      </div>

      {/* Interactive Live Scorecard & Lineups Modal */}
      <LiveScorecardModal
        match={activeScorecardMatch}
        open={!!activeScorecardMatch}
        onClose={() => setActiveScorecardMatch(null)}
      />

      {/* Interactive AI Pre-Match Predictor & Player H2H Modal */}
      <MatchPreviewModal
        homeTeam={previewMatch?.home_team || null}
        awayTeam={previewMatch?.away_team || null}
        homeLogo={previewMatch?.home_logo}
        awayLogo={previewMatch?.away_logo}
        leagueSlug={previewMatch?.espn_league || "all"}
        statusLabel={previewMatch ? matchStatusLabel(previewMatch) : undefined}
        open={!!previewMatch}
        onClose={() => setPreviewMatch(null)}
      />

      {/* Interactive H2H Modal */}
      {h2hTeams && (
        <H2HModal
          homeTeam={h2hTeams.home}
          awayTeam={h2hTeams.away}
          open={!!h2hTeams}
          onClose={() => setH2hTeams(null)}
        />
      )}
    </div>
  );
}
