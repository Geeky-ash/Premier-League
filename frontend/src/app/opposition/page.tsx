"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Compass, Layers, Info, Target, Home, Plane, ShieldCheck, Swords, CalendarDays, Radio, ChevronDown, Globe2 } from "lucide-react";
import {
  fetchOppositionClub,
  fetchOppositionLeagues,
  fetchTeamProfile,
  OppositionConcededTeam,
  OppositionLeague,
  OppositionLeagueClub,
  PositionalConcededStat,
  TeamProfileResponse,
} from "@/lib/api";
import { getClubCrest } from "@/lib/logos";
import { Crest, ErrorState, LoadingState, RESULT_STYLE, kickoff, shortDate, useLiveData } from "@/components/LiveDataBits";
import PlayerPhoto from "@/components/PlayerPhoto";

const POSITIONS = ["ST", "LW", "RW", "CAM", "CM", "LB", "RB", "CB"] as const;
const PREMIER_LEAGUE = "GB1";
const DEFAULT_CLUB = "Arsenal";
const SMALL_SAMPLE = 3;

// League picker groups (Transfermarkt competition codes).
const REGIONS: { label: string; codes: string[] }[] = [
  { label: "Europe: big five", codes: ["GB1", "ES1", "L1", "IT1", "FR1"] },
  {
    label: "Rest of Europe",
    codes: ["NL1", "PO1", "SC1", "BE1", "TR1", "A1", "C1", "DK1", "GR1", "NO1", "SE1", "PL1", "TS1", "KR1", "SER1", "RO1", "UKR1", "RU1"],
  },
  { label: "Americas", codes: ["BRA1", "ARG1", "MEX1", "MLS1"] },
  { label: "Asia and Oceania", codes: ["SA1", "JAP1", "RSK1", "AUS1"] },
];

const ROLE_LABELS: Record<string, string> = {
  ST: "Striker",
  LW: "Left winger",
  RW: "Right winger",
  CAM: "Attacking midfielder",
  CM: "Central midfielder",
  LB: "Left-back",
  RB: "Right-back",
  CB: "Centre-back",
};

// Where each attacking role sits on the pitch (the club being analysed defends the bottom goal).
const PITCH: Record<string, { top: string; left: string }> = {
  ST: { top: "82%", left: "50%" },
  LW: { top: "66%", left: "17%" },
  RW: { top: "66%", left: "83%" },
  CAM: { top: "62%", left: "50%" },
  CM: { top: "38%", left: "50%" },
  LB: { top: "28%", left: "20%" },
  RB: { top: "28%", left: "80%" },
  CB: { top: "14%", left: "50%" },
};

/** Goals + assists conceded per game to players in this role. */
const involvement = (s?: PositionalConcededStat) =>
  s ? Number((s.goals_conceded_per_game + s.assists_conceded_per_game).toFixed(2)) : 0;

type Exposure = "weak" | "average" | "strong";

/** Compared with the league average for the role: 25% above is a weak spot, 25% below a strength. */
function exposure(s?: PositionalConcededStat): Exposure {
  const avg = s?.league_average_per_game;
  if (!s || !avg) return "average";
  const ratio = involvement(s) / avg;
  return ratio >= 1.25 ? "weak" : ratio <= 0.75 ? "strong" : "average";
}

const EXPOSURE_STYLE: Record<Exposure, string> = {
  weak: "bg-cohere-coral text-white",
  average: "bg-white text-cohere-primary",
  strong: "bg-cohere-pale-green text-cohere-deep-green",
};

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** ESPN team id from an 'espn-83-barcelona' slug or an ESPN crest URL ('.../500/83.png'). */
function espnId(text?: string | null): string | undefined {
  return text?.match(/^espn-(\d+)-/)?.[1] || text?.match(/teamlogos\/soccer\/\d+\/(\d+)\.png/)?.[1];
}

/** Premier League crests come from the PL site, other clubs' from ESPN; null shows initials. */
function crestFor(league: string, club: string, entry?: OppositionLeagueClub): string | null {
  if (league === PREMIER_LEAGUE) return getClubCrest(club);
  const id = espnId(entry?.espn_slug);
  return id ? `https://a.espncdn.com/i/teamlogos/soccer/500/${id}.png` : null;
}

/** Our club for an ESPN team: by ESPN id first, then by name ("AFC Bournemouth" → "Bournemouth"). */
function matchClub(clubs: OppositionLeagueClub[], espnName: string, espnTeamSlug: string, logo?: string): string | undefined {
  const id = espnId(logo);
  const byId = id ? clubs.find((c) => espnId(c.espn_slug) === id) : undefined;
  if (byId) return byId.name;
  const key = (x: string) => slugify(x).replace(/(^|-)(afc|fc)(-|$)/g, "$1").replace(/^-|-$/g, "");
  for (const target of [key(espnName), key(espnTeamSlug)].filter(Boolean)) {
    const hit =
      clubs.find((c) => key(c.name) === target) ||
      clubs.find((c) => target.startsWith(key(c.name) + "-") || key(c.name).startsWith(target + "-"));
    if (hit) return hit.name;
  }
  return undefined;
}

/** "strikers, left-backs and centre-backs" */
function roleList(roles: string[]): string {
  const names = roles.map((r) => ROLE_LABELS[r].toLowerCase() + "s");
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function readFromUrl(): { league: string | null; club: string | null } {
  if (typeof window === "undefined") return { league: null, club: null };
  const params = new URLSearchParams(window.location.search);
  return { league: params.get("league"), club: params.get("club") };
}

/** Where the URL points: its league and club if both exist, the club's league if only the club does. */
function resolveSelection(leagues: OppositionLeague[], league: string | null, club: string | null) {
  const wanted = (league || "").toUpperCase();
  const inLeague = (lg: OppositionLeague, name: string) => lg.clubs.find((c) => slugify(c.name) === slugify(name))?.name;
  const named = leagues.find((lg) => lg.code === wanted);
  if (named && club && inLeague(named, club)) return { league: named.code, club: inLeague(named, club)! };
  if (club && !named) {
    for (const lg of leagues) {
      const hit = inLeague(lg, club);
      if (hit) return { league: lg.code, club: hit };
    }
  }
  const fallback = named || leagues.find((lg) => lg.code === PREMIER_LEAGUE) || leagues[0];
  const first = fallback.code === PREMIER_LEAGUE && inLeague(fallback, DEFAULT_CLUB) ? DEFAULT_CLUB : fallback.clubs[0]?.name;
  return { league: fallback.code, club: first || "" };
}

const loadProfile = (key: string) => {
  const [league, club] = key.split("::");
  return fetchOppositionClub(club, league);
};

export default function OppositionAnalysisPage() {
  const [leagues, setLeagues] = useState<OppositionLeague[]>([]);
  const [leagueCode, setLeagueCode] = useState<string>("");
  const [club, setClub] = useState<string>("");
  const [highlightedPos, setHighlightedPos] = useState<string | null>(null);

  useEffect(() => {
    const fromUrl = readFromUrl();
    fetchOppositionLeagues()
      .then((list) => {
        setLeagues(list);
        const sel = resolveSelection(list, fromUrl.league, fromUrl.club);
        setLeagueCode(sel.league);
        setClub(sel.club);
      })
      .catch(() => {
        // Without the index, still show the requested (or default) Premier League club.
        setLeagueCode((fromUrl.league || PREMIER_LEAGUE).toUpperCase());
        setClub(fromUrl.club || DEFAULT_CLUB);
      });
  }, []);

  const league = leagues.find((lg) => lg.code === leagueCode);
  const clubs = useMemo(() => league?.clubs ?? [], [league]);
  const clubNames = useMemo(() => clubs.map((c) => c.name), [clubs]);
  const entry = clubs.find((c) => c.name === club);

  const select = useCallback((nextLeague: string, nextClub: string) => {
    setLeagueCode(nextLeague);
    setClub(nextClub);
    setHighlightedPos(null);
    const url = new URL(window.location.href);
    url.searchParams.set("league", nextLeague);
    url.searchParams.set("club", nextClub);
    window.history.replaceState(null, "", url.toString());
  }, []);
  const chooseClub = useCallback((next: string) => select(leagueCode, next), [select, leagueCode]);
  const chooseLeague = (code: string) => {
    const next = leagues.find((lg) => lg.code === code);
    if (next) select(code, code === PREMIER_LEAGUE ? DEFAULT_CLUB : next.clubs[0]?.name || "");
  };

  const { data: team, error, loading, retry } = useLiveData<OppositionConcededTeam>(
    leagueCode && club ? `${leagueCode}::${club}` : "",
    loadProfile
  );
  const leagueName = league?.name || team?.league?.name || "Premier League";
  const crest = club ? crestFor(leagueCode, club, entry) : null;
  const grouped = REGIONS.map((r) => ({ ...r, leagues: r.codes.map((c) => leagues.find((lg) => lg.code === c)).filter(Boolean) as OppositionLeague[] }));
  const ungrouped = leagues.filter((lg) => !REGIONS.some((r) => r.codes.includes(lg.code)));

  return (
    <div className="space-y-8 animate-fade-in font-body text-cohere-ink">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-cohere-coral">
            <Compass size={14} /> Opposition analysis
          </div>
          <h1 className="text-3xl font-display font-medium text-cohere-primary tracking-tight mt-1">
            How {club || "a club"} concede
          </h1>
          <p className="text-sm text-cohere-body-muted mt-1 max-w-2xl">
            Scout an opponent&apos;s defence before you face them: who scores against them, which shapes hurt them, and
            how they defend at home and away. {leagues.length > 1 ? `${leagues.length} leagues covered. ` : ""}Every number is
            from recorded matches.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 bg-white p-2.5 rounded-lg border border-cohere-hairline shrink-0 shadow-sm">
          <div className="flex items-center gap-2 sm:pr-3 sm:border-r border-cohere-hairline">
            <Globe2 size={18} className="text-cohere-slate shrink-0" />
            <div>
              <label htmlFor="league-select" className="text-[10px] font-mono font-bold text-cohere-muted uppercase block">
                League
              </label>
              <div className="relative">
                <select
                  id="league-select"
                  value={leagueCode}
                  onChange={(e) => chooseLeague(e.target.value)}
                  disabled={leagues.length === 0}
                  className="appearance-none bg-transparent text-sm font-bold text-cohere-primary cursor-pointer focus:outline-none pr-5 max-w-[15rem]"
                >
                  {leagues.length === 0 && <option value={leagueCode}>{leagueName}</option>}
                  {grouped.map((g) =>
                    g.leagues.length ? (
                      <optgroup key={g.label} label={g.label}>
                        {g.leagues.map((lg) => (
                          <option key={lg.code} value={lg.code}>
                            {lg.name} ({lg.country})
                          </option>
                        ))}
                      </optgroup>
                    ) : null
                  )}
                  {ungrouped.map((lg) => (
                    <option key={lg.code} value={lg.code}>
                      {lg.name} ({lg.country})
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none text-cohere-slate" />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-sm bg-cohere-soft-stone border border-cohere-hairline p-1 flex items-center justify-center shrink-0">
              {club && <Crest src={crest} name={club} size={30} />}
            </div>
            <div>
              <label htmlFor="club-select" className="text-[10px] font-mono font-bold text-cohere-muted uppercase block">
                Analyse club{clubs.length ? ` (${clubs.length})` : ""}
              </label>
              <div className="relative">
                <select
                  id="club-select"
                  value={club}
                  onChange={(e) => chooseClub(e.target.value)}
                  className="appearance-none bg-transparent text-sm font-bold text-cohere-primary cursor-pointer focus:outline-none pr-5 max-w-[15rem]"
                >
                  {(clubNames.length ? clubNames : club ? [club] : []).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} className="absolute right-0 top-1/2 -translate-y-1/2 pointer-events-none text-cohere-slate" />
              </div>
            </div>
          </div>
        </div>
      </div>

      <HowToUse />

      {club && leagueCode && (
        <LiveSeason
          key={`${leagueCode}::${club}`}
          club={club}
          slug={league ? entry?.espn_slug ?? null : leagueCode === PREMIER_LEAGUE ? slugify(club) : null}
          leagueName={leagueName}
          clubs={clubs}
          onAnalyse={chooseClub}
        />
      )}

      {loading && !team ? (
        <LoadingState text={`Loading ${club || "the club"}'s defensive profile…`} />
      ) : error ? (
        <ErrorState
          error={error}
          notFoundTitle={`No full-season profile for ${club}`}
          notFoundHint={`This club isn't in the latest ${leagueName} season in the source data. Pick another club.`}
          failTitle="Couldn't load this club's profile"
          onRetry={retry}
        />
      ) : team ? (
        <SeasonProfile
          team={team}
          leagueName={leagueName}
          highlightedPos={highlightedPos}
          setHighlightedPos={setHighlightedPos}
          clubs={clubNames}
          onAnalyse={chooseClub}
        />
      ) : null}
    </div>
  );
}

function HowToUse() {
  return (
    <details className="cohere-card-white p-4 group">
      <summary className="cursor-pointer list-none flex items-center justify-between text-sm font-semibold text-cohere-primary">
        <span className="flex items-center gap-2">
          <Info size={16} className="text-cohere-action-blue" /> What this page is for
        </span>
        <ChevronDown size={16} className="text-cohere-slate transition-transform group-open:rotate-180" />
      </summary>
      <ul className="mt-3 space-y-1.5 text-sm text-cohere-slate list-disc pl-5">
        <li>
          <strong className="text-cohere-ink">Coaches and analysts:</strong> find the channel to attack. If a club concedes
          far more than average to wingers, overload the flanks; if strikers rarely score against them, look for goals
          from midfield.
        </li>
        <li>
          <strong className="text-cohere-ink">Fantasy managers:</strong> pick attackers whose position this week&apos;s
          opponent is weak against, and defenders facing sides that rarely score.
        </li>
        <li>
          <strong className="text-cohere-ink">Bettors and fans:</strong> check whether a defence is as good away as at home,
          how often it keeps a clean sheet, and which formations have caused it problems.
        </li>
        <li>
          Pick any of the covered leagues, from the Premier League and LaLiga to the Brasileirão, MLS and the J1 League.
          Each club is compared with the other clubs in its own league.
        </li>
        <li>
          Positions are compared with the league average for that role. Red means at least 25% more goals + assists
          conceded than average (a weak spot), green at least 25% fewer (a strength).
        </li>
      </ul>
    </details>
  );
}

/* ── This season, live from ESPN ── */

function LiveSeason({
  club,
  slug,
  leagueName,
  clubs,
  onAnalyse,
}: {
  club: string;
  /** ESPN team-page slug; null when ESPN doesn't cover this league. */
  slug: string | null;
  leagueName: string;
  clubs: OppositionLeagueClub[];
  onAnalyse: (c: string) => void;
}) {
  const { data, error, loading, retry } = useLiveData<TeamProfileResponse>(slug || "", fetchTeamProfile);

  const league = data?.team.league;
  const leagueResults = useMemo(
    () => (data && league ? data.results.filter((r) => r.competition_code === league.code && r.completed) : []),
    [data, league]
  );
  const nextLeague = data && league ? data.fixtures.find((f) => f.competition_code === league.code) : undefined;
  const conceded = leagueResults.reduce((sum, r) => sum + (r.goals_against ?? 0), 0);
  const cleanSheets = leagueResults.filter((r) => (r.goals_against ?? 0) === 0).length;
  const withShots = leagueResults.filter((r) => r.stats?.shots_conceded != null);
  const shotsConceded = withShots.length
    ? withShots.reduce((sum, r) => sum + (r.stats?.shots_conceded ?? 0), 0) / withShots.length
    : null;
  const lastSix = leagueResults.slice(0, 6).reverse();
  const nextOpponent = nextLeague
    ? matchClub(clubs, nextLeague.opponent.name, nextLeague.opponent.slug, nextLeague.opponent.logo)
    : undefined;

  return (
    <section className="cohere-card-white p-5 space-y-4" aria-labelledby="live-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="live-heading" className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider flex items-center gap-1.5">
          <Radio size={14} className="text-cohere-coral" /> This season so far {league ? `· ${league.name}` : ""}
        </h2>
        {slug && <span className="text-[11px] font-mono text-cohere-slate">Live from ESPN</span>}
      </div>

      {!slug ? (
        <p className="text-sm text-cohere-slate">
          Live results aren&apos;t available for the {leagueName}: ESPN doesn&apos;t cover it. The full-season profile below
          is still complete.
        </p>
      ) : loading && !data ? (
        <p className="text-sm text-cohere-slate">Loading this season&apos;s results…</p>
      ) : error || !data ? (
        <p className="text-sm text-cohere-slate">
          This season&apos;s live numbers couldn&apos;t be loaded.{" "}
          <button type="button" onClick={retry} className="underline font-semibold text-cohere-primary">
            Try again
          </button>
        </p>
      ) : leagueResults.length === 0 ? (
        <p className="text-sm text-cohere-slate">No league matches played yet this season.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Stat label="League position" value={data.team.standing?.rank ? ordinal(data.team.standing.rank) : "–"} hint={league?.name} />
            <Stat
              label="Goals conceded"
              value={(conceded / leagueResults.length).toFixed(2)}
              hint={`per game · ${conceded} in ${leagueResults.length}`}
            />
            <Stat label="Clean sheets" value={String(cleanSheets)} hint={`${Math.round((cleanSheets / leagueResults.length) * 100)}% of matches`} />
            <Stat
              label="Shots conceded"
              value={shotsConceded != null ? shotsConceded.toFixed(1) : "–"}
              hint={shotsConceded != null ? `per game · last ${withShots.length} with stats` : "No box scores yet"}
            />
            <div className="p-3 rounded bg-cohere-soft-stone/60 border border-cohere-hairline">
              <div className="text-[10px] font-mono font-bold uppercase text-cohere-muted">Last {lastSix.length} (oldest → newest)</div>
              <div className="flex gap-1 mt-2">
                {lastSix.map((r) => (
                  <span
                    key={r.id}
                    title={`${shortDate(r.date)} ${r.venue === "H" ? "vs" : "at"} ${r.opponent.name}: ${r.goals_for}–${r.goals_against}`}
                    className={`w-6 h-6 rounded text-[11px] font-mono font-bold flex items-center justify-center ${RESULT_STYLE[r.result]}`}
                  >
                    {r.result}
                  </span>
                ))}
              </div>
              <div className="text-[11px] text-cohere-slate mt-1.5">
                Conceded {lastSix.map((r) => r.goals_against ?? 0).join(", ")}
              </div>
            </div>
          </div>

          {nextLeague && (
            <div className="flex flex-wrap items-center gap-3 text-sm border-t border-cohere-hairline pt-3">
              <CalendarDays size={16} className="text-cohere-slate" />
              <span className="text-cohere-slate">Next league match:</span>
              <Crest src={nextLeague.opponent.logo} name={nextLeague.opponent.name} size={18} />
              <span className="font-semibold text-cohere-primary">
                {nextLeague.venue === "H" ? "vs" : "at"} {nextLeague.opponent.name}
              </span>
              <span className="text-cohere-slate font-mono text-xs">{kickoff(nextLeague.date)}</span>
              {nextOpponent && nextOpponent !== club && (
                <button
                  type="button"
                  onClick={() => onAnalyse(nextOpponent)}
                  className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded bg-cohere-primary text-white text-xs font-semibold"
                >
                  <Swords size={13} /> Analyse {nextOpponent}
                </button>
              )}
              <Link href={`/team/${data.team.slug}`} className={`${nextOpponent && nextOpponent !== club ? "" : "ml-auto"} text-xs font-semibold text-cohere-action-blue hover:underline`}>
                Team page →
              </Link>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: string }) {
  return (
    <div className="p-3 rounded bg-cohere-soft-stone/60 border border-cohere-hairline">
      <div className="text-[10px] font-mono font-bold uppercase text-cohere-muted">{label}</div>
      <div className={`text-xl font-bold font-mono mt-1 ${accent || "text-cohere-primary"}`}>{value}</div>
      {hint && <div className="text-[11px] text-cohere-slate mt-0.5">{hint}</div>}
    </div>
  );
}

/* ── Latest completed season, from transfermarkt-datasets ── */

function SeasonProfile({
  team,
  leagueName,
  highlightedPos,
  setHighlightedPos,
  clubs,
  onAnalyse,
}: {
  team: OppositionConcededTeam;
  leagueName: string;
  highlightedPos: string | null;
  setHighlightedPos: (p: string | null) => void;
  clubs: string[];
  onAnalyse: (c: string) => void;
}) {
  const roles = [...POSITIONS].sort((a, b) => involvement(team.positions[b]) - involvement(team.positions[a]));
  const weakest = roles.filter((r) => exposure(team.positions[r]) === "weak");
  const strongest = [...roles].reverse().filter((r) => exposure(team.positions[r]) === "strong");
  const middling = roles.filter((r) => exposure(team.positions[r]) === "average");
  const current = highlightedPos ? team.positions[highlightedPos] : null;
  const leagueAvg = team.league_goals_conceded_per_game;
  const clubCount = team.league?.clubs ?? 20;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-cohere-hairline pb-2">
        <h2 className="text-lg font-display font-medium text-cohere-primary">Full season {team.season}</h2>
        <span className="text-[11px] font-mono text-cohere-slate">
          Latest {team.league?.name || leagueName} season in the source data · {team.matches} matches
        </span>
      </div>

      {/* Headline numbers */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Kpi
          label="Goals conceded"
          value={`${team.goals_conceded_per_game} / game`}
          hint={`${team.goals_conceded_total ?? "–"} in total${team.goals_conceded_rank ? ` · ranked ${ordinal(team.goals_conceded_rank)} of ${clubCount} (1st = fewest)` : ""}${
            leagueAvg ? ` · league average ${leagueAvg}` : ""
          }`}
          accent={leagueAvg && team.goals_conceded_per_game <= leagueAvg ? "text-cohere-deep-green" : "text-cohere-coral"}
        />
        <Kpi
          label="Clean sheets"
          value={team.overall ? String(team.overall.clean_sheets) : "–"}
          hint={team.overall ? `${Math.round((team.overall.clean_sheets / team.overall.matches) * 100)}% of matches · conceded 2+ in ${team.overall.conceded_2_plus}` : undefined}
        />
        <Kpi
          label="Shots conceded"
          value={team.shots_conceded_per_game != null ? `${team.shots_conceded_per_game} / game` : "–"}
          hint={
            team.shots_on_target_conceded_per_game != null
              ? `${team.shots_on_target_conceded_per_game} on target · ${team.corners_conceded_per_game} corners per game`
              : team.league && !team.league.has_shots
              ? "Only recorded for Premier League clubs"
              : "Not available for this club"
          }
        />
        <Kpi
          label="Defensive rating"
          value={`${team.overall_defensive_rating} / 10`}
          hint="Goals conceded per game scaled across the league: 10 = fewest, 0 = most"
        />
      </div>

      {/* Home / away */}
      {team.home && team.away && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {([["Home", team.home, Home], ["Away", team.away, Plane]] as const).map(([label, split, Icon]) => (
            <div key={label} className="cohere-card-white p-4 flex items-center gap-4">
              <Icon size={20} className="text-cohere-slate shrink-0" />
              <div className="flex-1">
                <div className="text-xs font-mono font-bold uppercase text-cohere-muted">{label}</div>
                <div className="text-sm text-cohere-ink mt-0.5">
                  <strong className="font-mono text-cohere-primary text-base">{split.goals_conceded_per_game}</strong> conceded per game ·{" "}
                  {split.clean_sheets} clean sheet{split.clean_sheets === 1 ? "" : "s"} in {split.matches} · 2+ conceded{" "}
                  {split.conceded_2_plus === 1 ? "once" : `${split.conceded_2_plus} times`}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Summary sentence */}
      <div className="rounded-lg border border-cohere-hairline bg-cohere-soft-stone/50 p-4 text-sm text-cohere-ink flex gap-3">
        <ShieldCheck size={18} className="text-cohere-deep-green shrink-0 mt-0.5" />
        <p>
          {weakest.length
            ? `Weak spots: ${roleList(weakest)} (well above the league average for goals + assists conceded). `
            : "No position stands out as a weak spot: every role is within 25% of the league average or better. "}
          {strongest.length >= 4
            ? `Well below the league average against ${strongest.length} of ${POSITIONS.length} positions${
                middling.length ? `; about average against ${roleList(middling)}` : ""
              }.`
            : strongest.length
            ? `Strongest against ${roleList(strongest)}.`
            : ""}
          {team.home && team.away && Math.abs(team.home.goals_conceded_per_game - team.away.goals_conceded_per_game) >= 0.3
            ? ` They concede noticeably more ${team.away.goals_conceded_per_game > team.home.goals_conceded_per_game ? "away" : "at home"} (${team.home.goals_conceded_per_game} home vs ${team.away.goals_conceded_per_game} away).`
            : ""}
        </p>
      </div>

      {/* Pitch and inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 lg:self-start product-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider flex items-center gap-1.5">
              <Layers size={14} className="text-cohere-coral" /> Goals + assists conceded, by the attacker&apos;s position
            </h3>
            <span className="text-[11px] font-mono text-cohere-slate">{team.club} defend the bottom goal</span>
          </div>

          <div className="relative w-full aspect-[4/3] rounded-lg overflow-hidden border border-cohere-deep-green/40 bg-[#003c33] shadow-md">
            <div className="absolute inset-4 border border-white/25 rounded-md pointer-events-none" />
            <div className="absolute top-4 left-1/2 -translate-x-1/2 w-48 h-20 border border-white/25 border-t-0 rounded-b-md pointer-events-none" />
            <div className="absolute top-1/2 left-4 right-4 h-px bg-white/25 -translate-y-1/2 pointer-events-none" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-28 h-28 rounded-full border border-white/25 pointer-events-none" />
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-48 h-20 border border-white/40 border-b-0 rounded-t-md pointer-events-none" />
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-20 h-8 border border-white/40 border-b-0 rounded-t-sm pointer-events-none" />
            <div className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[9px] font-mono text-white/60 pointer-events-none">{team.club} goal</div>

            {POSITIONS.map((pos) => {
              const stat = team.positions[pos];
              const score = involvement(stat);
              const isSelected = highlightedPos === pos;
              return (
                <button
                  key={pos}
                  type="button"
                  style={{ top: PITCH[pos].top, left: PITCH[pos].left }}
                  onClick={() => setHighlightedPos(isSelected ? null : pos)}
                  aria-pressed={isSelected}
                  aria-label={`${ROLE_LABELS[pos]}: ${score} goals + assists conceded per game`}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 transition-all z-10 flex flex-col items-center ${
                    isSelected ? "scale-125" : "hover:scale-110"
                  }`}
                >
                  <span
                    className={`w-10 h-10 rounded-full flex items-center justify-center font-bold font-mono text-xs shadow-md border ${
                      isSelected ? "border-white ring-4 ring-white/70" : "border-white/40"
                    } ${EXPOSURE_STYLE[exposure(stat)]}`}
                  >
                    {pos}
                  </span>
                  <span className="text-[9px] font-mono font-bold text-white bg-cohere-primary/90 px-1 rounded mt-0.5 border border-white/20 whitespace-nowrap">
                    {score} G+A
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-cohere-slate font-mono">
            <span>
              Per game, vs the league average for each role
              {team.other_goals_conceded
                ? ` · plus ${team.other_goals_conceded} other goal${team.other_goals_conceded === 1 ? "" : "s"} (own goals, goalkeepers, unknown position)`
                : ""}
            </span>
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-cohere-coral" /> weak spot
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-white border border-cohere-hairline" /> about average
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-cohere-pale-green border border-cohere-deep-green/30" /> strength
              </span>
            </span>
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="cohere-card-white p-5">
            <div className="flex items-center justify-between pb-3 border-b border-cohere-hairline">
              <h3 className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider flex items-center gap-1.5">
                <Target size={14} className="text-cohere-coral" />
                {highlightedPos ? `${ROLE_LABELS[highlightedPos]} (${highlightedPos})` : "Pick a position"}
              </h3>
              {highlightedPos && (
                <button type="button" onClick={() => setHighlightedPos(null)} className="text-[11px] font-mono text-cohere-coral hover:underline">
                  Clear
                </button>
              )}
            </div>
            {current && highlightedPos ? (
              <RoleDetail role={highlightedPos} stat={current} clubCount={clubCount} />
            ) : (
              <p className="py-8 text-center text-xs text-cohere-muted">
                Click a position on the pitch or in the list to compare it with the league.
              </p>
            )}
          </div>

          <div className="cohere-card-white p-4">
            <h3 className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider mb-2.5">All positions, most conceded first</h3>
            <div className="space-y-1.5">
              {roles.map((p) => {
                const s = team.positions[p];
                if (!s) return null;
                const exp = exposure(s);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setHighlightedPos(p)}
                    className={`w-full p-2 rounded-sm text-left flex items-center justify-between transition-colors border ${
                      highlightedPos === p ? "bg-cohere-soft-stone border-cohere-coral" : "bg-white border-cohere-hairline hover:bg-cohere-soft-stone/40"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className={`text-[11px] font-mono font-bold w-9 text-center rounded py-0.5 border border-cohere-hairline ${EXPOSURE_STYLE[exp]}`}>{p}</span>
                      <span className="text-xs text-cohere-ink font-medium">{ROLE_LABELS[p]}</span>
                    </span>
                    <span className="text-right text-[11px] font-mono text-cohere-slate">
                      <strong className="text-cohere-primary">{involvement(s)}</strong> / gm
                      {s.league_average_per_game != null && <> · avg {s.league_average_per_game}</>}
                      {s.league_rank != null && <> · {ordinal(s.league_rank)}</>}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-cohere-slate mt-2">Rank: 1st = conceded the fewest to that role in the league.</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Formations team={team} />
        <ScorersAgainst team={team} clubs={clubs} onAnalyse={onAnalyse} />
      </div>

      <MatchTimeline team={team} />

      <p className="text-[11px] font-mono text-cohere-slate">
        Source: {team.source}. Positions are each player&apos;s main position on Transfermarkt, not where they stood in that match.
      </p>
    </div>
  );
}

function Kpi({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: string }) {
  return (
    <div className="cohere-card-white">
      <div className="text-xs uppercase font-mono tracking-wider font-bold text-cohere-muted">{label}</div>
      <div className={`text-2xl font-bold font-mono mt-1 ${accent || "text-cohere-primary"}`}>{value}</div>
      {hint && <div className="text-xs text-cohere-slate mt-1">{hint}</div>}
    </div>
  );
}

function RoleDetail({ role, stat, clubCount }: { role: string; stat: PositionalConcededStat; clubCount: number }) {
  const total = involvement(stat);
  const avg = stat.league_average_per_game ?? null;
  const max = Math.max(total, avg ?? 0, 0.01);
  const diff = avg ? Math.round(((total - avg) / avg) * 100) : null;
  return (
    <div className="mt-4 space-y-4">
      <div className="p-3.5 rounded-lg bg-cohere-soft-stone border border-cohere-hairline flex items-center justify-between">
        <div>
          <span className="text-[10px] font-mono text-cohere-muted uppercase font-bold">Goals + assists conceded</span>
          <div className="text-2xl font-bold font-mono text-cohere-coral">{total} / game</div>
        </div>
        <div className="text-right text-[11px] text-cohere-slate">
          <div className="font-bold text-cohere-primary">Season totals</div>
          {stat.goals_conceded_total} goals, {stat.assists_conceded_total} assists
        </div>
      </div>
      {avg != null && (
        <div className="space-y-2">
          {[
            { label: "This club", value: total, color: "bg-cohere-coral" },
            { label: "League average", value: avg, color: "bg-cohere-slate" },
          ].map((row) => (
            <div key={row.label}>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-cohere-ink">{row.label}</span>
                <span className="font-mono font-bold text-cohere-primary">{row.value}</span>
              </div>
              <div className="w-full bg-cohere-soft-stone h-2 rounded-full overflow-hidden">
                <div className={`${row.color} h-full rounded-full`} style={{ width: `${(row.value / max) * 100}%` }} />
              </div>
            </div>
          ))}
          <p className="text-xs text-cohere-slate">
            {diff === null || diff === 0
              ? "Exactly the league average."
              : `${Math.abs(diff)}% ${diff > 0 ? "more" : "fewer"} than the average club conceded to ${ROLE_LABELS[role].toLowerCase()}s`}
            {stat.league_rank ? ` · ranked ${ordinal(stat.league_rank)} of ${clubCount} (1st = fewest).` : "."}
          </p>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="p-2 rounded bg-cohere-soft-stone/40 border border-cohere-hairline">
          Goals: <strong className="font-mono">{stat.goals_conceded_per_game}</strong> / game
        </div>
        <div className="p-2 rounded bg-cohere-soft-stone/40 border border-cohere-hairline">
          Assists: <strong className="font-mono">{stat.assists_conceded_per_game}</strong> / game
        </div>
      </div>
    </div>
  );
}

function Formations({ team }: { team: OppositionConcededTeam }) {
  const rows = Object.entries(team.formations || {}).sort((a, b) => b[1].matches - a[1].matches || a[0].localeCompare(b[0]));
  const base = team.goals_conceded_per_game;
  const max = Math.max(...rows.map(([, f]) => f.goals_conceded_per_game), 0.01);
  return (
    <section className="cohere-card-white p-5">
      <h3 className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider mb-1">Goals conceded by the opponent&apos;s formation</h3>
      <p className="text-[11px] text-cohere-slate mb-3">
        Season average: {base} per game. Formations seen fewer than {SMALL_SAMPLE} times are greyed out: too few matches to read much into.
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-cohere-slate">No formation data for this season.</p>
      ) : (
        <table className="w-full text-xs">
          <thead>
            <tr className="text-[10px] font-mono uppercase text-cohere-muted text-left">
              <th className="py-1 font-bold">Formation</th>
              <th className="py-1 font-bold text-right">Matches</th>
              <th className="py-1 font-bold pl-3">Conceded / game</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([fmt, f]) => {
              const small = f.matches < SMALL_SAMPLE;
              const worse = f.goals_conceded_per_game > base;
              return (
                <tr key={fmt} className={`border-t border-cohere-hairline ${small ? "opacity-50" : ""}`}>
                  <td className="py-1.5 font-mono font-semibold text-cohere-primary">{fmt}</td>
                  <td className="py-1.5 text-right font-mono">{f.matches}</td>
                  <td className="py-1.5 pl-3">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-1.5 bg-cohere-soft-stone rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${worse ? "bg-cohere-coral" : "bg-cohere-deep-green"}`}
                          style={{ width: `${(f.goals_conceded_per_game / max) * 100}%` }}
                        />
                      </div>
                      <span className="font-mono font-bold w-9 text-right">{f.goals_conceded_per_game.toFixed(2)}</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ScorersAgainst({ team, clubs, onAnalyse }: { team: OppositionConcededTeam; clubs: string[]; onAnalyse: (c: string) => void }) {
  const rows = team.top_scorers_against || [];
  return (
    <section className="cohere-card-white p-5">
      <h3 className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider mb-1">Who hurt them most</h3>
      <p className="text-[11px] text-cohere-slate mb-3">Opposing players with the most goals against {team.club} in {team.season}.</p>
      {rows.length === 0 ? (
        <p className="text-sm text-cohere-slate">No goals recorded against this club.</p>
      ) : (
        <ol className="space-y-2">
          {rows.map((p, i) => (
            <li key={p.player_id} className="flex items-center gap-3">
              <span className="w-4 text-[11px] font-mono font-bold text-cohere-slate">{i + 1}</span>
              <span className="w-9 h-9 rounded-full overflow-hidden border border-cohere-hairline bg-cohere-soft-stone shrink-0">
                <PlayerPhoto srcs={[p.photo]} name={p.name} size={36} />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-cohere-primary truncate">{p.name}</span>
                {clubs.includes(p.club) ? (
                  <button type="button" onClick={() => onAnalyse(p.club)} className="text-[11px] text-cohere-action-blue hover:underline">
                    {p.club}
                  </button>
                ) : (
                  <span className="text-[11px] text-cohere-slate">{p.club}</span>
                )}
              </span>
              <span className="text-xs font-mono text-cohere-ink whitespace-nowrap">
                <strong>{p.goals}</strong> G · {p.assists} A
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function MatchTimeline({ team }: { team: OppositionConcededTeam }) {
  const rows = team.matches_list || [];
  if (rows.length === 0) return null;
  const max = Math.max(...rows.map((r) => r.goals_against), 1);
  return (
    <section className="cohere-card-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <h3 className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider">Goals conceded, match by match</h3>
        <span className="flex items-center gap-3 text-[11px] font-mono text-cohere-slate">
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-cohere-primary" /> home
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm bg-cohere-action-blue" /> away
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2.5 h-2.5 rounded-sm border-2 border-cohere-deep-green" /> clean sheet
          </span>
        </span>
      </div>
      <div className="flex items-end gap-[3px] h-32" role="list" aria-label="Goals conceded in each league match, oldest first">
        {rows.map((r, i) => {
          const result = r.goals_for > r.goals_against ? "W" : r.goals_for === r.goals_against ? "D" : "L";
          const label = `${r.date} ${r.venue === "H" ? "vs" : "at"} ${r.opponent}: ${r.goals_for}–${r.goals_against} (${result})${
            r.opponent_formation ? `, opponent in ${r.opponent_formation}` : ""
          }`;
          return (
            <div key={`${r.date}-${i}`} role="listitem" title={label} aria-label={label} className="flex-1 h-full flex flex-col justify-end">
              {r.goals_against === 0 ? (
                <div className="h-2 rounded-sm border-2 border-cohere-deep-green" />
              ) : (
                <div
                  className={`rounded-sm ${r.venue === "H" ? "bg-cohere-primary" : "bg-cohere-action-blue"}`}
                  style={{ height: `${(r.goals_against / max) * 100}%` }}
                />
              )}
            </div>
          );
        })}
      </div>
      <div className="flex justify-between text-[10px] font-mono text-cohere-slate mt-1.5">
        <span>{rows[0].date}</span>
        <span>Tallest bar = {max} goals · hover a bar for the match</span>
        <span>{rows[rows.length - 1].date}</span>
      </div>
    </section>
  );
}
