"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { CalendarDays, ListChecks, Shirt } from "lucide-react";
import { fetchPlayerProfile, PlayerMatch, PlayerProfileResponse, PlayerStatLine } from "@/lib/api";
import { Crest, ErrorState, LoadingState, RESULT_STYLE, shortDate, useLiveData } from "@/components/LiveDataBits";

type Column = { key: keyof PlayerStatLine; label: string; title: string };

const SEASON_COLUMNS: Column[] = [
  { key: "appearances", label: "Apps", title: "Appearances" },
  { key: "starts", label: "Starts", title: "Starts" },
  { key: "goals", label: "G", title: "Goals" },
  { key: "assists", label: "A", title: "Assists" },
  { key: "shots", label: "Sh", title: "Shots" },
  { key: "shots_on_target", label: "SoT", title: "Shots on target" },
  { key: "yellow_cards", label: "YC", title: "Yellow cards" },
  { key: "red_cards", label: "RC", title: "Red cards" },
  { key: "saves", label: "Sv", title: "Saves" },
  { key: "goals_conceded", label: "GC", title: "Goals conceded" },
];

const MATCH_COLUMNS: Column[] = [
  { key: "goals", label: "G", title: "Goals" },
  { key: "assists", label: "A", title: "Assists" },
  { key: "shots", label: "Sh", title: "Shots" },
  { key: "shots_on_target", label: "SoT", title: "Shots on target" },
  { key: "saves", label: "Sv", title: "Saves" },
  { key: "yellow_cards", label: "YC", title: "Yellow cards" },
  { key: "red_cards", label: "RC", title: "Red cards" },
];

const TILES: { key: keyof PlayerStatLine; label: string }[] = [
  { key: "starts", label: "Starts" },
  { key: "goals", label: "Goals" },
  { key: "assists", label: "Assists" },
  { key: "shots_on_target", label: "Shots on target" },
  { key: "yellow_cards", label: "Yellow cards" },
  { key: "red_cards", label: "Red cards" },
];

const KEEPER_ONLY = new Set<keyof PlayerStatLine>(["saves", "goals_conceded"]);

/** Columns with at least one number; goalkeeper columns only when one is above zero. */
function present(columns: Column[], rows: PlayerStatLine[]) {
  return columns.filter((c) => rows.some((r) => (KEEPER_ONLY.has(c.key) ? (r[c.key] ?? 0) > 0 : r[c.key] != null)));
}

function cell(v: number | null | undefined) {
  return v == null ? "–" : v;
}

function StartedBadge({ started }: { started: boolean | null }) {
  if (started == null) return <span className="text-cohere-muted">–</span>;
  return (
    <span
      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
        started ? "bg-cohere-primary text-white" : "bg-cohere-soft-stone text-cohere-slate"
      }`}
    >
      {started ? "Started" : "Sub"}
    </span>
  );
}

export default function PlayerPage() {
  const params = useParams();
  const id = decodeURIComponent(String(params?.id || ""));
  const { data, error, loading, retry } = useLiveData<PlayerProfileResponse>(id, fetchPlayerProfile);
  const [hiddenComps, setHiddenComps] = useState<Record<string, boolean>>({});
  const [venue, setVenue] = useState<"all" | "H" | "A">("all");
  const [startsOnly, setStartsOnly] = useState(false);

  const competitions = useMemo(() => Array.from(new Set((data?.matches ?? []).map((m) => m.competition).filter(Boolean))), [data]);
  const anyStartFlag = (data?.matches ?? []).some((m) => m.started != null);

  const matches = useMemo(
    () =>
      (data?.matches ?? []).filter(
        (m: PlayerMatch) =>
          !hiddenComps[m.competition] && (venue === "all" || m.venue === venue) && (!startsOnly || m.started === true),
      ),
    [data, hiddenComps, venue, startsOnly],
  );

  if (loading && !data) return <LoadingState text="Loading this season's numbers and match log…" />;
  if (error || !data) {
    return (
      <ErrorState
        error={error}
        notFoundTitle="We couldn't find that player"
        notFoundHint="Try searching for them by name from the search bar."
        failTitle="This player page couldn't load"
        onRetry={retry}
      />
    );
  }

  const { player, season } = data;
  const seasonCols = present(SEASON_COLUMNS, season.competitions);
  const matchCols = present(MATCH_COLUMNS, data.matches);
  const facts = [
    player.age != null ? { label: "Age", value: `${player.age}${player.date_of_birth ? ` (${player.date_of_birth})` : ""}` } : null,
    player.height ? { label: "Height", value: player.height } : null,
    player.weight ? { label: "Weight", value: player.weight } : null,
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <div className="space-y-6 animate-fade-in pb-16 font-body text-cohere-ink">
      {/* ── Header ── */}
      <div className="cohere-card-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center gap-5">
        <Crest src={player.photo} name={player.name} size={96} round />
        <div className="flex-1 min-w-0 space-y-1.5">
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-cohere-coral flex items-center gap-2">
            {player.position || "Player"}
            {player.jersey && (
              <span className="inline-flex items-center gap-1 text-cohere-slate">
                <Shirt size={11} /> #{player.jersey}
              </span>
            )}
          </div>
          <h1 className="text-2xl md:text-3xl font-display font-medium tracking-tight text-cohere-primary">{player.name}</h1>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-cohere-slate">
            {player.team && (
              <Link href={`/team/${player.team.slug}`} className="inline-flex items-center gap-1.5 font-medium text-cohere-ink hover:text-cohere-coral">
                <Crest src={player.team.logo} name={player.team.name} size={18} />
                {player.team.name}
              </Link>
            )}
            {player.nationality && (
              <span className="inline-flex items-center gap-1.5">
                {player.flag && <Crest src={player.flag} name={player.nationality} size={16} />}
                {player.nationality}
              </span>
            )}
            {facts.map((f) => (
              <span key={f.label}>
                <span className="text-cohere-muted">{f.label}:</span> {f.value}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ── Season totals ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {TILES.map((t) => (
          <div key={t.key} className="cohere-card-white p-4">
            <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-cohere-muted">{t.label}</div>
            <div className="text-2xl font-display font-medium text-cohere-primary mt-1">{cell(season.totals[t.key])}</div>
          </div>
        ))}
      </div>

      {/* ── Season by competition ── */}
      <section className="cohere-card-white p-0 overflow-hidden">
        <h2 className="px-4 py-3 bg-cohere-soft-stone border-b border-cohere-hairline text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
          <ListChecks size={14} /> This season by competition
        </h2>
        {season.competitions.length === 0 ? (
          <p className="px-4 py-6 text-sm text-cohere-slate">No appearances recorded this season yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] font-mono font-bold uppercase text-cohere-muted border-b border-cohere-hairline">
                  <th className="text-left px-4 py-2">Competition</th>
                  {seasonCols.map((c) => (
                    <th key={c.key} className="px-2 py-2 text-center" title={c.title}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-cohere-hairline">
                {season.competitions.map((c) => (
                  <tr key={c.name}>
                    <td className="px-4 py-2 font-medium">{c.name}</td>
                    {seasonCols.map((col) => (
                      <td key={col.key} className="px-2 py-2 text-center font-mono">
                        {cell(c[col.key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ── Match log ── */}
      <section className="cohere-card-white p-0 overflow-hidden">
        <div className="px-4 py-3 bg-cohere-soft-stone border-b border-cohere-hairline space-y-2.5">
          <h2 className="text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary flex items-center gap-2">
            <CalendarDays size={14} /> Match log
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            {competitions.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setHiddenComps((prev) => ({ ...prev, [c]: !prev[c] }))}
                className={`px-3 py-1 rounded-pill text-[11px] font-mono font-bold border ${
                  hiddenComps[c] ? "bg-white text-cohere-muted border-cohere-hairline line-through" : "bg-cohere-primary text-white border-cohere-primary"
                }`}
              >
                {c}
              </button>
            ))}
            <span className="mx-1 h-4 w-px bg-cohere-hairline" />
            {(["all", "H", "A"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVenue(v)}
                className={`px-3 py-1 rounded-pill text-[11px] font-mono font-bold border ${
                  venue === v ? "bg-cohere-ink text-white border-cohere-ink" : "bg-white text-cohere-ink border-cohere-hairline"
                }`}
              >
                {v === "all" ? "Home & away" : v === "H" ? "Home" : "Away"}
              </button>
            ))}
            {anyStartFlag && (
              <label className="ml-1 inline-flex items-center gap-1.5 text-[11px] font-mono font-bold text-cohere-ink cursor-pointer">
                <input type="checkbox" checked={startsOnly} onChange={(e) => setStartsOnly(e.target.checked)} />
                Starts only
              </label>
            )}
          </div>
        </div>
        {matches.length === 0 ? (
          <p className="px-4 py-6 text-sm text-cohere-slate">
            {data.matches.length === 0 ? "No matches recorded this season yet." : "No matches fit these filters."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[10px] font-mono font-bold uppercase text-cohere-muted border-b border-cohere-hairline">
                  <th className="text-left px-4 py-2">Date</th>
                  <th className="text-left px-2 py-2 hidden md:table-cell">Competition</th>
                  <th className="text-left px-2 py-2">Opponent</th>
                  <th className="px-2 py-2 text-center">Result</th>
                  {anyStartFlag && <th className="px-2 py-2 text-center">Role</th>}
                  {matchCols.map((c) => (
                    <th key={c.key} className="px-2 py-2 text-center" title={c.title}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-cohere-hairline">
                {matches.map((m) => (
                  <tr key={m.id} className="hover:bg-cohere-soft-stone/30">
                    <td className="px-4 py-2 font-mono text-xs whitespace-nowrap">{shortDate(m.date)}</td>
                    <td className="px-2 py-2 text-xs text-cohere-slate hidden md:table-cell">{m.competition}</td>
                    <td className="px-2 py-2">
                      <Link href={`/team/${m.opponent.slug}`} className="flex items-center gap-2 min-w-0 hover:text-cohere-coral">
                        <span className="text-[10px] font-mono text-cohere-muted w-3">{m.venue === "H" ? "vs" : "@"}</span>
                        <Crest src={m.opponent.logo} name={m.opponent.name} size={18} />
                        <span className="truncate">{m.opponent.name}</span>
                      </Link>
                    </td>
                    <td className="px-2 py-2 text-center whitespace-nowrap">
                      {m.result && (
                        <span className={`inline-flex w-5 h-5 items-center justify-center rounded text-[10px] font-bold mr-1.5 ${RESULT_STYLE[m.result]}`}>
                          {m.result}
                        </span>
                      )}
                      <span className="font-mono text-xs">
                        {m.goals_for != null && m.goals_against != null ? `${m.goals_for}–${m.goals_against}` : "–"}
                      </span>
                    </td>
                    {anyStartFlag && (
                      <td className="px-2 py-2 text-center">
                        <StartedBadge started={m.started} />
                      </td>
                    )}
                    {matchCols.map((c) => (
                      <td key={c.key} className="px-2 py-2 text-center font-mono">
                        {cell(m[c.key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="text-[11px] font-mono text-cohere-slate">
        Source: {data.source}. ESPN doesn&apos;t publish minutes played or match ratings for most leagues, so they aren&apos;t shown.
        {anyStartFlag && " Started/Sub is only published for the most recent games."}
      </p>
    </div>
  );
}
