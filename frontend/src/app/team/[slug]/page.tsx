"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CalendarDays, History, Loader2, RotateCcw, Shield, Users, Activity, Radio } from "lucide-react";
import { ApiError, fetchTeamProfile, TeamFixture, TeamMatch, TeamProfileResponse, TeamResult } from "@/lib/api";

const RESULTS_PREVIEW = 12;

const RESULT_STYLE: Record<string, string> = {
  W: "bg-cohere-deep-green text-white",
  D: "bg-cohere-slate text-white",
  L: "bg-cohere-coral text-white",
};

const POSITION_GROUPS = ["Goalkeeper", "Defender", "Midfielder", "Forward"];

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

/** ESPN crest image, or the team's initials when there is none. */
function Crest({ src, name, size }: { src?: string; name: string; size: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <span
        className="inline-flex items-center justify-center rounded-full bg-cohere-soft-stone text-cohere-slate font-mono font-bold shrink-0"
        style={{ width: size, height: size, fontSize: Math.max(8, size / 2.8) }}
      >
        {initials(name)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      className="object-contain shrink-0"
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  );
}

function shortDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

function fixtureWhen(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Date to be confirmed";
  return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Home team first, as scores are normally written. */
function sides(m: TeamMatch, teamName: string) {
  const us = { name: teamName, goals: m.goals_for };
  const them = { name: m.opponent.name, goals: m.goals_against };
  return m.venue === "H" ? { home: us, away: them } : { home: them, away: us };
}

function signed(n: number) {
  return n > 0 ? `+${n}` : `${n}`;
}

function StatTile({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded border border-cohere-hairline bg-white px-3 py-2.5">
      <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-cohere-muted">{label}</div>
      <div className="text-lg font-display font-medium text-cohere-primary mt-0.5">{value}</div>
      {hint && <div className="text-[10px] font-mono text-cohere-slate">{hint}</div>}
    </div>
  );
}

function OpponentLink({ m }: { m: TeamMatch }) {
  return (
    <Link href={`/team/${m.opponent.slug}`} className="flex items-center gap-2 min-w-0 hover:text-cohere-coral">
      <Crest src={m.opponent.logo} name={m.opponent.name} size={20} />
      <span className="truncate font-medium">{m.opponent.name}</span>
    </Link>
  );
}

function ResultRow({ r }: { r: TeamResult }) {
  const s = r.stats;
  return (
    <li className="px-4 py-3 flex items-center gap-3 text-sm">
      <span className="w-12 shrink-0 text-[11px] font-mono text-cohere-slate">{shortDate(r.date)}</span>
      <span className="w-6 shrink-0 text-[10px] font-mono font-bold text-cohere-slate text-center rounded bg-cohere-soft-stone border border-cohere-hairline">
        {r.neutral ? "N" : r.venue}
      </span>
      <div className="flex-1 min-w-0">
        <OpponentLink m={r} />
        <div className="text-[11px] font-mono text-cohere-slate truncate mt-0.5">
          {r.competition}
          {s && (
            <>
              {" · "}
              {s.possession != null && `${Math.round(s.possession)}% poss · `}
              {s.shots != null && `${s.shots} shots`}
              {s.shots_on_target != null && ` (${s.shots_on_target} on target)`}
            </>
          )}
        </div>
      </div>
      <span className="font-mono font-bold text-cohere-primary tabular-nums shrink-0">
        {r.goals_for}–{r.goals_against}
      </span>
      <span className={`w-6 h-6 shrink-0 rounded text-[11px] font-mono font-bold flex items-center justify-center ${RESULT_STYLE[r.result]}`}>
        {r.result}
      </span>
    </li>
  );
}

function FixtureRow({ f, teamName }: { f: TeamFixture; teamName: string }) {
  const { home, away } = sides(f, teamName);
  return (
    <li className="px-4 py-3 space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-cohere-slate">
        <span className="truncate">{f.competition}</span>
        {f.live ? (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cohere-coral text-white font-bold shrink-0">
            <Radio size={10} /> LIVE {f.status_detail}
          </span>
        ) : (
          <span className="shrink-0">{fixtureWhen(f.date)}</span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-sm">
        <OpponentLink m={f} />
        <span className="text-[10px] font-mono font-bold text-cohere-slate shrink-0">
          {f.neutral ? "Neutral" : f.venue === "H" ? "Home" : "Away"}
        </span>
      </div>
      {f.live && (
        <div className="text-xs font-mono font-bold text-cohere-primary">
          {home.name} {home.goals ?? 0}–{away.goals ?? 0} {away.name}
        </div>
      )}
    </li>
  );
}

export default function TeamPage() {
  const params = useParams();
  const slug = String(params?.slug || "").toLowerCase();

  const [data, setData] = useState<TeamProfileResponse | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [competition, setCompetition] = useState("all");
  const [venue, setVenue] = useState<"all" | "H" | "A">("all");
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchTeamProfile(slug)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setData(null);
        // A network failure (server asleep or restarting) has no status and a browser message.
        setError(
          err instanceof ApiError
            ? { status: err.status, message: err.message }
            : { status: 0, message: "Couldn't reach the server." }
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, attempt]);

  useEffect(() => {
    setCompetition("all");
    setVenue("all");
    setShowAll(false);
  }, [slug]);

  const results = useMemo(
    () =>
      (data?.results ?? []).filter(
        (r) => (competition === "all" || r.competition_code === competition) && (venue === "all" || r.venue === venue)
      ),
    [data, competition, venue]
  );
  const resultCompetitions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of data?.results ?? []) if (!seen.has(r.competition_code)) seen.set(r.competition_code, r.competition);
    return Array.from(seen, ([code, name]) => ({ code, name }));
  }, [data]);
  const squadGroups = useMemo(() => {
    const groups = new Map<string, TeamProfileResponse["squad"]>();
    for (const p of data?.squad ?? []) {
      const key = POSITION_GROUPS.includes(p.position) ? p.position : "Other";
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    return [...POSITION_GROUPS, "Other"].filter((g) => groups.has(g)).map((g) => ({ name: g, players: groups.get(g)! }));
  }, [data]);

  if (loading && !data) {
    return (
      <div className="py-24 flex flex-col items-center gap-3 text-cohere-slate text-sm font-mono">
        <Loader2 className="animate-spin" size={20} />
        Loading the latest fixtures, results and squad…
      </div>
    );
  }

  if (error || !data) {
    const notFound = error?.status === 404;
    return (
      <div className="max-w-xl mx-auto py-16 px-4">
        <div className="cohere-card-white p-8 text-center space-y-3">
          <Shield className="mx-auto text-cohere-slate" size={28} />
          <h1 className="text-xl font-display font-medium text-cohere-primary">
            {notFound ? "We couldn't find that team" : "This team page couldn't load"}
          </h1>
          <p className="text-sm text-cohere-slate">
            {notFound
              ? "Try searching for the club or national team by name from the search bar."
              : `${error?.message || "The live data service didn't respond."} It may be starting up; please try again in a moment.`}
          </p>
          {!notFound && (
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-cohere-primary text-white text-sm font-semibold"
            >
              <RotateCcw size={14} /> Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  const { team, summary, fixtures, match_stats: ms, squad } = data;
  const standing = team.standing;
  const live = fixtures.find((f) => f.live);
  const visibleResults = showAll ? results : results.slice(0, RESULTS_PREVIEW);

  return (
    <div className="space-y-6 animate-fade-in pb-16 font-body text-cohere-ink">
      {/* ── Header ── */}
      <div className="cohere-card-white p-5 sm:p-6 flex flex-col md:flex-row md:items-center gap-5">
        <div className="w-20 h-20 shrink-0 rounded-lg bg-cohere-soft-stone border border-cohere-hairline flex items-center justify-center p-2">
          <Crest src={team.logo} name={team.name} size={64} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-cohere-coral">
            {team.league?.name || (data.competitions[0]?.name ?? "Football")}
          </div>
          <h1 className="text-2xl md:text-3xl font-display font-medium tracking-tight text-cohere-primary">{team.name}</h1>
          {standing?.summary && <p className="text-sm text-cohere-slate mt-0.5">{standing.summary}</p>}
          {summary.form.length > 0 && (
            <div className="flex items-center gap-1.5 mt-2">
              <span className="text-[10px] font-mono font-bold uppercase text-cohere-muted mr-1">Form</span>
              {summary.form.map((f, i) => (
                <span key={i} className={`w-5 h-5 rounded text-[10px] font-mono font-bold flex items-center justify-center ${RESULT_STYLE[f]}`}>
                  {f}
                </span>
              ))}
            </div>
          )}
        </div>
        {standing && standing.played != null && (
          <div className="grid grid-cols-4 gap-2 text-center shrink-0">
            {[
              ["Pos", standing.rank ?? "–"],
              ["P", standing.played],
              ["GD", standing.goals_for != null && standing.goals_against != null ? signed(standing.goals_for - standing.goals_against) : "–"],
              ["Pts", standing.points ?? "–"],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded border border-cohere-hairline px-3 py-2 min-w-[56px]">
                <div className="text-[10px] font-mono font-bold text-cohere-muted">{label}</div>
                <div className="text-lg font-display font-medium text-cohere-primary">{value}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {live && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-lg border border-cohere-coral bg-cohere-coral/10 text-sm">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cohere-coral text-white text-[11px] font-mono font-bold">
            <Radio size={12} /> LIVE {live.status_detail}
          </span>
          <span className="font-semibold text-cohere-primary">
            {sides(live, team.name).home.name} {sides(live, team.name).home.goals ?? 0}–{sides(live, team.name).away.goals ?? 0}{" "}
            {sides(live, team.name).away.name}
          </span>
          <span className="text-xs text-cohere-slate hidden sm:inline">{live.competition}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* ── Results ── */}
        <section className="lg:col-span-2 cohere-card-white p-0 overflow-hidden">
          <div className="px-4 py-3 bg-cohere-soft-stone border-b border-cohere-hairline space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
                <History size={14} /> Results this season
              </h2>
              <span className="text-[11px] font-mono text-cohere-slate">{results.length} matches</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {[{ code: "all", name: "All competitions" }, ...resultCompetitions].map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setCompetition(c.code)}
                  className={`px-3 py-1 rounded-pill text-[11px] font-mono font-bold border transition-all ${
                    competition === c.code
                      ? "bg-cohere-primary text-white border-cohere-primary"
                      : "bg-white text-cohere-ink border-cohere-hairline hover:bg-white/60"
                  }`}
                >
                  {c.name}
                </button>
              ))}
              <span className="mx-1 h-4 w-px bg-cohere-hairline" />
              {(
                [
                  ["all", "Home & away"],
                  ["H", "Home"],
                  ["A", "Away"],
                ] as const
              ).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setVenue(v)}
                  className={`px-3 py-1 rounded-pill text-[11px] font-mono font-bold border transition-all ${
                    venue === v
                      ? "bg-cohere-primary text-white border-cohere-primary"
                      : "bg-white text-cohere-ink border-cohere-hairline hover:bg-white/60"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {results.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-cohere-slate">
              {data.results.length === 0 ? "No completed matches yet this season." : "No matches for these filters."}
            </p>
          ) : (
            <>
              <ul className="divide-y divide-cohere-hairline">
                {visibleResults.map((r) => (
                  <ResultRow key={r.id} r={r} />
                ))}
              </ul>
              {results.length > RESULTS_PREVIEW && (
                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  className="w-full py-3 text-xs font-mono font-bold text-cohere-primary border-t border-cohere-hairline hover:bg-cohere-soft-stone/50"
                >
                  {showAll ? "Show fewer" : `Show all ${results.length} results`}
                </button>
              )}
            </>
          )}
        </section>

        <div className="space-y-6">
          {/* ── Fixtures ── */}
          <section className="cohere-card-white p-0 overflow-hidden">
            <h2 className="px-4 py-3 bg-cohere-soft-stone border-b border-cohere-hairline text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
              <CalendarDays size={14} /> Upcoming fixtures
            </h2>
            {fixtures.length === 0 ? (
              <p className="px-4 py-6 text-sm text-cohere-slate">No fixtures scheduled yet.</p>
            ) : (
              <ul className="divide-y divide-cohere-hairline">
                {fixtures.slice(0, 6).map((f) => (
                  <FixtureRow key={f.id} f={f} teamName={team.name} />
                ))}
              </ul>
            )}
          </section>

          {/* ── Season summary ── */}
          <section className="cohere-card-white p-4 space-y-3">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
              <Activity size={14} /> Season, all competitions
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <StatTile label="Played" value={summary.played} hint={`${summary.wins}W ${summary.draws}D ${summary.losses}L`} />
              <StatTile
                label="Win rate"
                value={summary.played ? `${Math.round((summary.wins / summary.played) * 100)}%` : "–"}
              />
              <StatTile
                label="Goals"
                value={`${summary.goals_for}–${summary.goals_against}`}
                hint={summary.played ? `${(summary.goals_for / summary.played).toFixed(2)} scored / game` : undefined}
              />
              <StatTile label="Clean sheets" value={summary.clean_sheets} />
            </div>
          </section>

          {/* ── Box-score averages ── */}
          {ms && (
            <section className="cohere-card-white p-4 space-y-3">
              <div>
                <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary">Match stats</h2>
                <p className="text-[11px] text-cohere-slate mt-0.5">Average over the last {ms.matches} matches with published box scores.</p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {ms.possession != null && <StatTile label="Possession" value={`${ms.possession}%`} />}
                {ms.shots != null && <StatTile label="Shots" value={ms.shots} hint={ms.shots_on_target != null ? `${ms.shots_on_target} on target` : undefined} />}
                {ms.shots_conceded != null && <StatTile label="Shots conceded" value={ms.shots_conceded} />}
                {ms.corners != null && <StatTile label="Corners" value={ms.corners} />}
                {ms.fouls != null && <StatTile label="Fouls" value={ms.fouls} />}
                {ms.yellow_cards != null && (
                  <StatTile label="Cards" value={ms.yellow_cards} hint={ms.red_cards ? `${ms.red_cards} red per game` : "yellow per game"} />
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* ── Squad ── */}
      {squad.length > 0 && (
        <section className="cohere-card-white p-4 sm:p-5 space-y-4">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
            <Users size={14} /> Squad ({squad.length})
          </h2>
          {squadGroups.map((g) => (
            <div key={g.name}>
              <h3 className="text-[11px] font-mono font-bold uppercase text-cohere-muted mb-2">{g.name}s</h3>
              <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {g.players.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={`/player/${encodeURIComponent(p.id)}`}
                      className="flex items-center gap-3 px-3 py-2 rounded border border-cohere-hairline hover:border-cohere-coral hover:bg-cohere-soft-stone/40 transition-colors"
                    >
                      <span className="w-7 text-center text-xs font-mono font-bold text-cohere-coral shrink-0">{p.jersey || "–"}</span>
                      <span className="min-w-0">
                        <span className="block text-sm font-medium text-cohere-primary truncate">{p.name}</span>
                        <span className="block text-[11px] font-mono text-cohere-slate truncate">
                          {[p.nationality, p.age ? `${p.age} yrs` : ""].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      <p className="text-[11px] font-mono text-cohere-slate">
        Source: {data.source} · updated {new Date(data.updated_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}. Times are shown in your local time zone.
      </p>
    </div>
  );
}
