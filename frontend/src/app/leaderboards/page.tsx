"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Trophy, TrendingUp, Sparkles, Shield, Clock, Globe2 } from "lucide-react";
import {
  espnHeadshot,
  fetchFilteredPlayerStats,
  fetchLeaderboardLeagues,
  fetchLeaderboards,
  fetchPlayers,
  FilteredPlayerRecord,
  LeaderboardLeague,
  LeaderboardPlayer,
  LeaderboardsResponse,
  PlayerRecord,
} from "@/lib/api";
import { getClubCrest, getPlayerPhoto } from "@/lib/logos";
import FilterBar, { FilterState } from "@/components/FilterBar";
import PlayerDetailDrawer from "@/components/PlayerDetailDrawer";

/** The detailed Premier League table (real 2025/26 dataset) — every category, filters, per-90. */
const DETAILED = "premier-league-detailed";
const DEFAULT_LEAGUE = "all";

const CATEGORIES = [
  { id: "goals", label: "Goals", icon: Trophy, unit: "goals", live: true },
  { id: "assists", label: "Assists", icon: Sparkles, unit: "assists", live: true },
  { id: "goal_contributions", label: "Goals + Assists", icon: Trophy, unit: "G+A", live: true },
  { id: "minutes_played", label: "Minutes Played", icon: Clock, unit: "mins", live: false },
  { id: "yellow_cards", label: "Yellow Cards", icon: Shield, unit: "cards", live: false },
  { id: "red_cards", label: "Red Cards", icon: Shield, unit: "cards", live: false },
  { id: "market_value_eur_m", label: "Market Value", icon: TrendingUp, unit: "€M", live: false },
];

const NO_PER_90 = new Set(["minutes_played", "market_value_eur_m"]);

// Used until /leaderboards/leagues answers (and if it cannot be reached).
const FALLBACK_LEAGUES: LeaderboardLeague[] = [
  { slug: "all", name: "All leagues", region: "World", kind: "all" },
  { slug: "premier-league", name: "Premier League", region: "England", kind: "league" },
  { slug: "la-liga", name: "La Liga", region: "Spain", kind: "league" },
  { slug: "bundesliga", name: "Bundesliga", region: "Germany", kind: "league" },
  { slug: "serie-a", name: "Serie A", region: "Italy", kind: "league" },
  { slug: "ligue-1", name: "Ligue 1", region: "France", kind: "league" },
];

const QUICK_PICKS = ["all", "premier-league", "la-liga", "bundesliga", "serie-a", "ligue-1"];

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

/** Player photo with an initials fallback when the image is missing. */
function PlayerPhoto({ src, name, size }: { src: string | null; name: string; size: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <div
        className="w-full h-full flex items-center justify-center bg-cohere-soft-stone text-cohere-slate font-mono font-bold"
        style={{ fontSize: Math.max(10, size / 3) }}
      >
        {initials(name)}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover object-top"
    />
  );
}

function Crest({ src, alt, size }: { src: string | null | undefined; alt: string; size: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={alt} width={size} height={size} loading="lazy" onError={() => setFailed(true)} className="object-contain" style={{ width: size, height: size }} />
  );
}

export default function SeasonLeaderboardsPage() {
  const router = useRouter();
  const [league, setLeague] = useState(DEFAULT_LEAGUE);
  const [leagues, setLeagues] = useState<LeaderboardLeague[]>(FALLBACK_LEAGUES);
  const [selectedCategory, setSelectedCategory] = useState("goals");
  const [data, setData] = useState<LeaderboardsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [drawerPlayer, setDrawerPlayer] = useState<PlayerRecord | null>(null);
  const [allPlayers, setAllPlayers] = useState<PlayerRecord[]>([]);
  const [filterState, setFilterState] = useState<FilterState>({
    sample_size: "season",
    min_minutes: 1,
    started_only: false,
    venue: "all",
    competition: "PL",
  });

  const isDetailed = league === DETAILED;
  const categories = useMemo(() => CATEGORIES.filter((c) => isDetailed || c.live), [isDetailed]);

  // ?league= and ?category= on first load. A category only the detailed table has selects it.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const rawLeague = params.get("league");
    const rawCat = params.get("category")?.toLowerCase();
    const matched = rawCat ? CATEGORIES.find((c) => c.id === rawCat || c.label.toLowerCase().includes(rawCat)) : undefined;
    if (rawLeague) setLeague(rawLeague);
    if (matched) {
      setSelectedCategory(matched.id);
      if (!matched.live) setLeague(DETAILED);
    }
  }, []);

  useEffect(() => {
    fetchLeaderboardLeagues()
      .then((res) => setLeagues(res.leagues))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (isDetailed && allPlayers.length === 0) fetchPlayers().then(setAllPlayers).catch(() => {});
  }, [isDetailed, allPlayers.length]);

  // Switching to a live league keeps the category only if live leagues rank it.
  const chooseLeague = (slug: string) => {
    setLeague(slug);
    if (slug !== DETAILED && !CATEGORIES.find((c) => c.id === selectedCategory)?.live) setSelectedCategory("goals");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("league", slug);
      window.history.replaceState(null, "", url.toString());
    }
  };

  const openRow = (p: LeaderboardPlayer) => {
    if (!isDetailed) {
      if (p.player_slug) router.push(`/player/${encodeURIComponent(p.player_slug)}`);
      return;
    }
    const full = allPlayers.find((r) => r.player_id === p.player_id);
    setDrawerPlayer(
      full ?? {
        player_id: p.player_id ?? 0,
        name: p.name,
        club: p.club,
        position: p.position,
        age: p.age ?? 0,
        appearances: p.appearances,
        minutes_played: p.minutes_played ?? 0,
        goals: p.goals ?? 0,
        assists: p.assists ?? 0,
        yellow_cards: p.yellow_cards ?? 0,
        red_cards: p.red_cards ?? 0,
        market_value_eur_m: p.market_value_eur_m ?? 0,
      }
    );
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    const done = (res: LeaderboardsResponse) => {
      if (!cancelled) setData(res);
    };
    const fail = (err: unknown) => {
      if (cancelled) return;
      setData(null);
      setError(err instanceof Error ? err.message : "Could not load the leaderboard.");
    };
    const finish = () => {
      if (!cancelled) setLoading(false);
    };

    if (!isDetailed) {
      fetchLeaderboards(selectedCategory, 25, league).then(done).catch(fail).finally(finish);
      return () => {
        cancelled = true;
      };
    }

    const hasCustomFilters =
      filterState.sample_size !== "season" || filterState.min_minutes > 1 || filterState.started_only;
    if (!hasCustomFilters) {
      fetchLeaderboards(selectedCategory, 25).then(done).catch(fail).finally(finish);
      return () => {
        cancelled = true;
      };
    }

    fetchFilteredPlayerStats({
      sample_size: filterState.sample_size,
      min_minutes: filterState.min_minutes,
      started_only: filterState.started_only,
      venue: filterState.venue,
      competition: filterState.competition,
    })
      .then((res) => {
        const pickStat = (p: FilteredPlayerRecord): number => {
          switch (selectedCategory) {
            case "assists":
              return p.assists;
            case "goal_contributions":
              return p.goals + p.assists;
            case "minutes_played":
              return p.minutes_played;
            case "yellow_cards":
              return p.yellow_cards;
            case "red_cards":
              return p.red_cards;
            case "market_value_eur_m":
              return p.market_value_eur_m;
            default:
              return p.goals;
          }
        };
        const leaders: LeaderboardPlayer[] = [...res.players]
          .sort((a, b) => pickStat(b) - pickStat(a))
          .slice(0, 25)
          .map((p, idx) => {
            const val = pickStat(p);
            const mins = Math.max(p.minutes_played || 90, 90);
            return {
              rank: idx + 1,
              player_id: p.player_id,
              name: p.name,
              club: p.club,
              position: p.position,
              age: p.age,
              appearances: p.matches_filtered,
              minutes_played: p.minutes_played,
              stat_name: selectedCategory.toUpperCase(),
              stat_value: Number(val),
              per_90_value: NO_PER_90.has(selectedCategory) ? 0 : Number(((val / mins) * 90).toFixed(2)),
              goals: p.goals,
              assists: p.assists,
              yellow_cards: p.yellow_cards,
              red_cards: p.red_cards,
              market_value_eur_m: p.market_value_eur_m,
            };
          });
        done({ stat_category: selectedCategory.toUpperCase(), leaders, season: res.season, league: DETAILED, league_name: "Premier League" });
      })
      .catch(() => fetchLeaderboards(selectedCategory, 25).then(done).catch(fail))
      .finally(finish);
    return () => {
      cancelled = true;
    };
  }, [selectedCategory, filterState, league, isDetailed]);

  const activeCategory = categories.find((c) => c.id === selectedCategory) || categories[0];

  const photoFor = (p: LeaderboardPlayer) => (isDetailed ? getPlayerPhoto(p.name) : espnHeadshot(p.player_slug));
  const crestFor = (p: LeaderboardPlayer) => (isDetailed ? getClubCrest(p.club) : p.team_logo);
  const rateFor = (p: LeaderboardPlayer) => {
    if (isDetailed) return NO_PER_90.has(selectedCategory) ? "" : `${p.per_90_value} / 90`;
    return p.per_game_value != null ? `${p.per_game_value} / game` : "";
  };
  const subtitleFor = (p: LeaderboardPlayer) =>
    isDetailed
      ? `${p.club} · ${p.appearances} Apps · ${p.minutes_played ?? 0} mins`
      : `${p.club}${league === "all" && p.league ? ` · ${p.league}` : ""} · ${p.appearances} Apps`;

  const liveLeagues = leagues.filter((l) => l.kind !== "cup");
  const cups = leagues.filter((l) => l.kind === "cup");
  const leagueLabel = isDetailed ? "Premier League (detailed)" : data?.league_name || leagues.find((l) => l.slug === league)?.name || "All leagues";
  const seasonLabel = data?.season || (isDetailed ? "2025/26" : "current season");

  const podium = data && data.leaders.length >= 3 ? [data.leaders[1], data.leaders[0], data.leaders[2]] : [];

  return (
    <div className="space-y-8 animate-fade-in font-body text-cohere-ink">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-cohere-coral">
          <Trophy size={14} /> {leagueLabel} // {seasonLabel}
        </div>
        <h2 className="text-3xl font-display font-medium text-cohere-primary tracking-tight mt-1">
          Football Statistical Leaders
        </h2>
        <p className="text-sm text-cohere-body-muted mt-1 max-w-2xl">
          {isDetailed
            ? "Real Premier League 2025/26 appearances, goals, assists, cards and market values (source: transfermarkt-datasets, CC0), with per-90 rates and filters over each player's match log."
            : "Live goals and assists for the current season across leagues and European cups worldwide (source: ESPN). “All leagues” combines the domestic leagues; MLS, Brazil and Argentina play calendar-year seasons."}
        </p>
      </div>

      {/* League selector */}
      <div className="cohere-card-white p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-cohere-slate shrink-0" htmlFor="league-select">
            <Globe2 size={14} /> League
          </label>
          <select
            id="league-select"
            value={league}
            onChange={(e) => chooseLeague(e.target.value)}
            className="w-full sm:w-80 px-3 py-2 rounded border border-cohere-hairline bg-white text-sm focus:outline-none focus:ring-2 focus:ring-cohere-primary/30"
          >
            <optgroup label="Live — current season">
              {liveLeagues.map((l) => (
                <option key={l.slug} value={l.slug}>
                  {l.kind === "all" ? "🌍 All leagues" : `${l.name} (${l.region})`}
                </option>
              ))}
            </optgroup>
            {cups.length > 0 && (
              <optgroup label="European cups — current season">
                {cups.map((l) => (
                  <option key={l.slug} value={l.slug}>
                    {l.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Detailed stats">
              <option value={DETAILED}>Premier League 2025/26 (cards, minutes, value)</option>
            </optgroup>
          </select>
        </div>
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {QUICK_PICKS.map((slug) => {
            const l = leagues.find((x) => x.slug === slug);
            if (!l) return null;
            const active = league === slug;
            return (
              <button
                key={slug}
                type="button"
                onClick={() => chooseLeague(slug)}
                className={`px-3 py-1.5 rounded-pill text-xs font-mono font-bold whitespace-nowrap shrink-0 border transition-all ${
                  active
                    ? "bg-cohere-primary text-white border-cohere-primary"
                    : "bg-white text-cohere-ink border-cohere-hairline hover:bg-cohere-soft-stone"
                }`}
              >
                {l.kind === "all" ? "All leagues" : l.name}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => chooseLeague(DETAILED)}
            className={`px-3 py-1.5 rounded-pill text-xs font-mono font-bold whitespace-nowrap shrink-0 border transition-all ${
              isDetailed
                ? "bg-cohere-primary text-white border-cohere-primary"
                : "bg-white text-cohere-ink border-cohere-hairline hover:bg-cohere-soft-stone"
            }`}
          >
            PL detailed
          </button>
        </div>
      </div>

      {isDetailed && <FilterBar initialFilters={filterState} onChange={setFilterState} showVenueToggle={false} />}

      {/* Category Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {categories.map((cat) => {
          const isSelected = selectedCategory === cat.id;
          const Icon = cat.icon;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-pill text-xs font-mono font-bold transition-all whitespace-nowrap shrink-0 border ${
                isSelected
                  ? "bg-cohere-primary text-white border-cohere-primary shadow-sm"
                  : "bg-white text-cohere-ink border-cohere-hairline hover:bg-cohere-soft-stone"
              }`}
            >
              <Icon size={14} />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>

      {data?.unavailable_leagues && data.unavailable_leagues.length > 0 && (
        <p className="text-xs font-mono text-cohere-slate">
          Not included right now (statistics unavailable): {data.unavailable_leagues.join(", ")}.
        </p>
      )}

      {/* Top 3 podium */}
      {!loading && podium.length === 3 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-end">
          {podium.map((p) => {
            const first = p.rank === 1;
            return (
              <div
                key={`podium-${p.rank}`}
                onClick={() => openRow(p)}
                className={`${
                  first
                    ? "product-card border border-cohere-coral p-6 shadow-sm order-1 md:order-2"
                    : `cohere-card-white p-5 hover:border-cohere-action-blue ${p.rank === 2 ? "order-2 md:order-1" : "order-3"}`
                } flex flex-col items-center text-center cursor-pointer transition-all`}
              >
                <div
                  className={`rounded-full font-mono font-bold flex items-center justify-center mb-3 ${
                    first
                      ? "w-9 h-9 bg-cohere-coral text-white text-sm shadow-sm"
                      : "w-8 h-8 bg-cohere-soft-stone text-cohere-slate text-xs border border-cohere-hairline"
                  }`}
                >
                  {first ? "👑 #1" : `#${p.rank}`}
                </div>
                <div
                  className={`relative rounded-full overflow-hidden mb-3 ${
                    first ? "w-20 h-20 border-2 border-cohere-coral bg-white shadow-md" : "w-16 h-16 border border-cohere-hairline bg-cohere-soft-stone"
                  }`}
                >
                  <PlayerPhoto src={photoFor(p)} name={p.name} size={first ? 80 : 64} />
                </div>
                <div className={`${first ? "text-base" : "text-sm"} font-bold text-cohere-primary truncate max-w-full`}>{p.name}</div>
                <div className="text-xs text-cohere-slate mt-0.5 flex items-center gap-1 max-w-full">
                  <Crest src={crestFor(p)} alt={p.club} size={14} />
                  <span className="truncate">{p.club}</span>
                </div>
                {!isDetailed && league === "all" && p.league && (
                  <div className="text-[10px] font-mono text-cohere-slate mt-0.5">{p.league}</div>
                )}
                <div className={`${first ? "text-3xl font-display font-medium text-cohere-coral" : "text-2xl font-bold font-mono text-cohere-primary"} mt-2`}>
                  {p.stat_value}
                  <span className="text-xs font-normal text-cohere-slate ml-1 font-body">{rateFor(p) && `(${rateFor(p)})`}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full table */}
      <div className="cohere-card-white p-0 overflow-hidden">
        <div className="px-6 py-4 bg-cohere-soft-stone border-b border-cohere-hairline flex items-center justify-between gap-3">
          <div className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider flex items-center gap-2">
            <span>Ranked Season Table</span>
            <span className="text-cohere-coral font-normal">({data?.leaders.length || 0} players)</span>
          </div>
          <span className="text-[11px] text-cohere-slate font-mono hidden sm:inline">
            {isDetailed ? "Click a row to open the player dossier" : "Click a row to open the player page"}
          </span>
        </div>

        {loading ? (
          <div className="py-20 text-center text-xs text-cohere-coral animate-pulse font-mono">Fetching ranked statistics...</div>
        ) : error ? (
          <div className="py-16 px-6 text-center text-sm text-cohere-slate">
            {error}
            <div className="text-xs mt-1">The live statistics service may be busy; please try again in a moment.</div>
          </div>
        ) : data && data.leaders.length === 0 ? (
          <div className="py-16 text-center text-sm text-cohere-slate">No players have registered this statistic yet this season.</div>
        ) : (
          <div className="divide-y divide-cohere-hairline">
            {data?.leaders.map((p) => (
              <div
                key={`${p.player_slug ?? p.player_id}-${p.rank}`}
                onClick={() => openRow(p)}
                className="p-4 flex items-center justify-between hover:bg-cohere-soft-stone/30 transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="text-xs font-mono font-bold text-cohere-slate w-6 text-center group-hover:text-cohere-coral transition-colors">
                    #{p.rank}
                  </span>
                  <div className="relative w-10 h-10 shrink-0">
                    <div className="w-10 h-10 rounded-full overflow-hidden border border-cohere-hairline bg-cohere-soft-stone">
                      <PlayerPhoto src={photoFor(p)} name={p.name} size={40} />
                    </div>
                    {crestFor(p) && (
                      <div className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-white p-0.5 border border-cohere-hairline flex items-center justify-center">
                        <Crest src={crestFor(p)} alt={p.club} size={12} />
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-cohere-primary group-hover:text-cohere-coral transition-colors truncate flex items-center gap-1.5">
                      <span className="truncate">{p.name}</span>
                      {p.position && <span className="chip-coral text-[10px] shrink-0 font-mono">{p.position}</span>}
                    </div>
                    <div className="text-xs text-cohere-slate truncate mt-0.5">{subtitleFor(p)}</div>
                  </div>
                </div>

                <div className="text-right pl-3 shrink-0">
                  <div className="text-base font-bold font-mono text-cohere-primary group-hover:text-cohere-coral transition-colors">
                    {p.stat_value}
                  </div>
                  <div className="text-[10px] text-cohere-muted uppercase font-mono font-bold">
                    {rateFor(p) || activeCategory.unit}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <PlayerDetailDrawer player={drawerPlayer} open={drawerPlayer !== null} onClose={() => setDrawerPlayer(null)} />
    </div>
  );
}
