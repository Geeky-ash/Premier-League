"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CalendarDays, History, Radio, Trophy, Sparkles, ArrowRight } from "lucide-react";
import { espnHeadshot, fetchLeagueProfile, LeagueLeader, LeagueMatch, LeagueProfileResponse } from "@/lib/api";
import PlayerPhoto from "@/components/PlayerPhoto";
import { Crest, ErrorState, LoadingState, kickoff, shortDate, useLiveData } from "@/components/LiveDataBits";

function signed(n: number | null) {
  if (n == null) return "–";
  return n > 0 ? `+${n}` : `${n}`;
}

function MatchRow({ m }: { m: LeagueMatch }) {
  const showScore = m.state === "in" || m.completed;
  return (
    <li className="px-4 py-2.5 text-sm">
      <div className="flex items-center justify-between text-[11px] font-mono text-cohere-slate mb-1">
        <span>{m.completed ? shortDate(m.date) : m.state === "in" ? "" : kickoff(m.date)}</span>
        {m.state === "in" && (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cohere-coral text-white font-bold">
            <Radio size={10} /> LIVE {m.status_detail}
          </span>
        )}
        {m.completed && m.status_detail && m.status_detail !== "FT" && <span>{m.status_detail}</span>}
      </div>
      {[m.home, m.away].map((side, i) => (
        <div key={i} className="flex items-center justify-between gap-2 py-0.5">
          <Link href={`/team/${side.slug}`} className={`flex items-center gap-2 min-w-0 hover:text-cohere-coral ${side.winner ? "font-semibold" : ""}`}>
            <Crest src={side.logo} name={side.name} size={18} />
            <span className="truncate">{side.name}</span>
          </Link>
          {showScore && <span className="font-mono font-bold tabular-nums text-cohere-primary">{side.score ?? "–"}</span>}
        </div>
      ))}
    </li>
  );
}

function LeaderList({ title, icon, leaders, unit }: { title: string; icon: React.ReactNode; leaders: LeagueLeader[]; unit: string }) {
  return (
    <section className="cohere-card-white p-0 overflow-hidden">
      <h2 className="px-4 py-3 bg-cohere-soft-stone border-b border-cohere-hairline text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
        {icon} {title}
      </h2>
      {leaders.length === 0 ? (
        <p className="px-4 py-6 text-sm text-cohere-slate">No statistics published yet this season.</p>
      ) : (
        <ol className="divide-y divide-cohere-hairline">
          {leaders.map((p, i) => (
            <li key={p.player_slug}>
              <Link href={`/player/${encodeURIComponent(p.player_slug)}`} className="px-4 py-2 flex items-center gap-3 text-sm hover:bg-cohere-soft-stone/40">
                <span className="w-5 text-[11px] font-mono font-bold text-cohere-slate">{i + 1}</span>
                <span className="w-8 h-8 rounded-full overflow-hidden border border-cohere-hairline bg-cohere-soft-stone shrink-0">
                  <PlayerPhoto srcs={[p.photo, espnHeadshot(p.player_slug)]} name={p.name} size={32} />
                </span>
                <Crest src={p.team_logo} name={p.club} size={18} />
                <span className="flex-1 min-w-0">
                  <span className="block truncate font-medium text-cohere-primary">{p.name}</span>
                  <span className="block truncate text-[11px] font-mono text-cohere-slate">
                    {p.club} · {p.appearances} apps
                  </span>
                </span>
                <span className="font-mono font-bold text-cohere-primary">
                  {p.value} <span className="text-[10px] font-normal text-cohere-slate">{unit}</span>
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function LeaguePage() {
  const params = useParams();
  const slug = String(params?.slug || "").toLowerCase();
  const { data, error, loading, retry } = useLiveData<LeagueProfileResponse>(slug, fetchLeagueProfile);
  const [group, setGroup] = useState(0);

  const notes = useMemo(() => {
    const seen = new Map<string, string>();
    const rows = data?.standings[group]?.rows ?? [];
    for (const r of rows) if (r.note?.description && !seen.has(r.note.description)) seen.set(r.note.description, r.note.color);
    return Array.from(seen, ([description, color]) => ({ description, color }));
  }, [data, group]);

  if (loading && !data) return <LoadingState text="Loading the table, fixtures and top scorers…" />;
  if (error || !data) {
    return (
      <ErrorState
        error={error}
        notFoundTitle="We don't cover that competition yet"
        notFoundHint="Pick a league from the Leagues menu or the leaderboards page."
        failTitle="This league page couldn't load"
        onRetry={retry}
      />
    );
  }

  const { league, standings, live, results, fixtures, leaders } = data;
  const table = standings[Math.min(group, Math.max(0, standings.length - 1))];

  return (
    <div className="space-y-6 animate-fade-in pb-16 font-body text-cohere-ink">
      {/* ── Header ── */}
      <div className="cohere-card-white p-5 sm:p-6 flex items-center gap-5">
        <div className="w-16 h-16 shrink-0 rounded-lg bg-cohere-soft-stone border border-cohere-hairline flex items-center justify-center p-2">
          <Crest src={league.logo} name={league.name} size={48} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-cohere-coral">{league.region}</div>
          <h1 className="text-2xl md:text-3xl font-display font-medium tracking-tight text-cohere-primary">{league.name}</h1>
          {league.season && <p className="text-sm text-cohere-slate mt-0.5">{league.season}</p>}
        </div>
        <Link
          href={`/leaderboards?league=${league.slug}`}
          className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded border border-cohere-hairline text-xs font-mono font-bold text-cohere-primary hover:bg-cohere-soft-stone"
        >
          Full leaderboard <ArrowRight size={12} />
        </Link>
      </div>

      {live.length > 0 && (
        <section className="cohere-card-white p-0 overflow-hidden border-cohere-coral">
          <h2 className="px-4 py-3 bg-cohere-coral/10 border-b border-cohere-hairline text-xs font-mono font-bold uppercase tracking-wider text-cohere-coral flex items-center gap-2">
            <Radio size={14} /> Live now
          </h2>
          <ul className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 divide-cohere-hairline">
            {live.map((m) => (
              <MatchRow key={m.id} m={m} />
            ))}
          </ul>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* ── Standings ── */}
        <section className="lg:col-span-2 cohere-card-white p-0 overflow-hidden">
          <div className="px-4 py-3 bg-cohere-soft-stone border-b border-cohere-hairline flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
              <Trophy size={14} /> Table
            </h2>
            {standings.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {standings.map((g, i) => (
                  <button
                    key={g.name || i}
                    type="button"
                    onClick={() => setGroup(i)}
                    className={`px-3 py-1 rounded-pill text-[11px] font-mono font-bold border ${
                      i === group ? "bg-cohere-primary text-white border-cohere-primary" : "bg-white text-cohere-ink border-cohere-hairline"
                    }`}
                  >
                    {g.name || `Group ${i + 1}`}
                  </button>
                ))}
              </div>
            )}
          </div>
          {!table ? (
            <p className="px-4 py-10 text-center text-sm text-cohere-slate">No table is published for this competition right now.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[10px] font-mono font-bold uppercase text-cohere-muted border-b border-cohere-hairline">
                    <th className="text-left px-3 py-2 w-8">#</th>
                    <th className="text-left px-2 py-2">Team</th>
                    <th className="px-2 py-2 text-center">P</th>
                    <th className="px-2 py-2 text-center hidden sm:table-cell">W</th>
                    <th className="px-2 py-2 text-center hidden sm:table-cell">D</th>
                    <th className="px-2 py-2 text-center hidden sm:table-cell">L</th>
                    <th className="px-2 py-2 text-center hidden md:table-cell">GF</th>
                    <th className="px-2 py-2 text-center hidden md:table-cell">GA</th>
                    <th className="px-2 py-2 text-center">GD</th>
                    <th className="px-3 py-2 text-center">Pts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cohere-hairline">
                  {table.rows.map((r) => (
                    <tr key={r.team.slug + r.rank} className="hover:bg-cohere-soft-stone/30">
                      <td className="px-3 py-2">
                        <span
                          className="inline-flex w-6 h-6 items-center justify-center rounded text-[11px] font-mono font-bold"
                          style={r.note?.color ? { backgroundColor: r.note.color, color: "#0b1f1a" } : undefined}
                          title={r.note?.description || undefined}
                        >
                          {r.rank}
                        </span>
                      </td>
                      <td className="px-2 py-2">
                        <Link href={`/team/${r.team.slug}`} className="flex items-center gap-2 min-w-0 hover:text-cohere-coral">
                          <Crest src={r.team.logo} name={r.team.name} size={20} />
                          <span className="truncate font-medium">{r.team.name}</span>
                        </Link>
                      </td>
                      <td className="px-2 py-2 text-center font-mono">{r.played ?? "–"}</td>
                      <td className="px-2 py-2 text-center font-mono hidden sm:table-cell">{r.wins ?? "–"}</td>
                      <td className="px-2 py-2 text-center font-mono hidden sm:table-cell">{r.draws ?? "–"}</td>
                      <td className="px-2 py-2 text-center font-mono hidden sm:table-cell">{r.losses ?? "–"}</td>
                      <td className="px-2 py-2 text-center font-mono hidden md:table-cell">{r.goals_for ?? "–"}</td>
                      <td className="px-2 py-2 text-center font-mono hidden md:table-cell">{r.goals_against ?? "–"}</td>
                      <td className="px-2 py-2 text-center font-mono">{signed(r.goal_difference)}</td>
                      <td className="px-3 py-2 text-center font-mono font-bold text-cohere-primary">{r.points ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {notes.length > 0 && (
                <ul className="px-4 py-3 border-t border-cohere-hairline flex flex-wrap gap-x-4 gap-y-1.5">
                  {notes.map((n) => (
                    <li key={n.description} className="flex items-center gap-1.5 text-[11px] text-cohere-slate">
                      <span className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: n.color || "#ccc" }} />
                      {n.description}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <div className="space-y-6">
          <section className="cohere-card-white p-0 overflow-hidden">
            <h2 className="px-4 py-3 bg-cohere-soft-stone border-b border-cohere-hairline text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
              <CalendarDays size={14} /> Upcoming fixtures
            </h2>
            {fixtures.length === 0 ? (
              <p className="px-4 py-6 text-sm text-cohere-slate">No fixtures scheduled in the next few matchdays.</p>
            ) : (
              <ul className="divide-y divide-cohere-hairline">
                {fixtures.slice(0, 10).map((m) => (
                  <MatchRow key={m.id} m={m} />
                ))}
              </ul>
            )}
          </section>

          <section className="cohere-card-white p-0 overflow-hidden">
            <h2 className="px-4 py-3 bg-cohere-soft-stone border-b border-cohere-hairline text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
              <History size={14} /> Latest results
            </h2>
            {results.length === 0 ? (
              <p className="px-4 py-6 text-sm text-cohere-slate">No recent results.</p>
            ) : (
              <ul className="divide-y divide-cohere-hairline">
                {results.slice(0, 10).map((m) => (
                  <MatchRow key={m.id} m={m} />
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <LeaderList title="Top scorers" icon={<Trophy size={14} />} leaders={leaders.goals} unit="goals" />
        <LeaderList title="Most assists" icon={<Sparkles size={14} />} leaders={leaders.assists} unit="assists" />
      </div>

      <p className="text-[11px] font-mono text-cohere-slate">
        Source: {data.source} · updated {new Date(data.updated_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}. Kick-off
        times are shown in your local time zone.
      </p>
    </div>
  );
}
