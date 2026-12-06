"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { espnHeadshot, fetchPlayerProfile, LeaderboardPlayer, PlayerProfileResponse } from "@/lib/api";
import { Crest, useLiveData } from "@/components/LiveDataBits";
import PlayerPhoto from "@/components/PlayerPhoto";

type Row = { label: string; a: number | null | undefined; b: number | null | undefined; digits?: number; lowerIsBetter?: boolean };

function per90(value: number, minutes: number | null | undefined): number | null {
  return minutes && minutes >= 90 ? Math.round((value * 90 * 100) / minutes) / 100 : null;
}

function CompareRow({ row }: { row: Row }) {
  const a = row.a ?? null;
  const b = row.b ?? null;
  const max = Math.max(a ?? 0, b ?? 0) || 1;
  const better = (x: number | null, y: number | null) =>
    x != null && y != null && x !== y && (row.lowerIsBetter ? x < y : x > y);
  const fmt = (v: number | null) => (v == null ? "–" : row.digits ? v.toFixed(row.digits) : String(v));
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 py-1.5">
      <div className="flex items-center justify-end gap-2">
        <span className={`font-mono text-sm ${better(a, b) ? "font-bold text-cohere-primary" : "text-cohere-ink"}`}>{fmt(a)}</span>
        <div className="w-24 h-1.5 bg-cohere-soft-stone rounded-full overflow-hidden flex justify-end">
          <div className="h-full bg-cohere-coral" style={{ width: `${((a ?? 0) / max) * 100}%` }} />
        </div>
      </div>
      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-cohere-slate text-center w-28">{row.label}</span>
      <div className="flex items-center gap-2">
        <div className="w-24 h-1.5 bg-cohere-soft-stone rounded-full overflow-hidden">
          <div className="h-full bg-cohere-primary" style={{ width: `${((b ?? 0) / max) * 100}%` }} />
        </div>
        <span className={`font-mono text-sm ${better(b, a) ? "font-bold text-cohere-primary" : "text-cohere-ink"}`}>{fmt(b)}</span>
      </div>
    </div>
  );
}

function Header({ p, align }: { p: LeaderboardPlayer; align: "left" | "right" }) {
  return (
    <Link
      href={`/player/${encodeURIComponent(p.player_slug || "")}`}
      className={`flex items-center gap-3 min-w-0 hover:opacity-80 ${align === "right" ? "flex-row-reverse text-right" : ""}`}
    >
      <div className="w-14 h-14 rounded-full overflow-hidden border border-cohere-hairline bg-cohere-soft-stone shrink-0">
        <PlayerPhoto srcs={[p.photo, espnHeadshot(p.player_slug)]} name={p.name} size={56} />
      </div>
      <div className="min-w-0">
        <div className="font-bold text-cohere-primary truncate">{p.name}</div>
        <div className={`text-xs text-cohere-slate flex items-center gap-1 ${align === "right" ? "justify-end" : ""}`}>
          <Crest src={p.team_logo} name={p.club} size={14} />
          <span className="truncate">{p.club}</span>
        </div>
        {p.league && <div className="text-[10px] font-mono text-cohere-muted">{p.league}</div>}
      </div>
    </Link>
  );
}

/** Two leaderboard players side by side: league numbers from the table, season totals from their player pages. */
export default function PlayerCompareModal({ a, b, onClose }: { a: LeaderboardPlayer; b: LeaderboardPlayer; onClose: () => void }) {
  const pa = useLiveData<PlayerProfileResponse>(a.player_slug || "", fetchPlayerProfile);
  const pb = useLiveData<PlayerProfileResponse>(b.player_slug || "", fetchPlayerProfile);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const league: Row[] = [
    { label: "Goals", a: a.goals, b: b.goals },
    { label: "Assists", a: a.assists, b: b.assists },
    { label: "Goals + assists", a: (a.goals ?? 0) + (a.assists ?? 0), b: (b.goals ?? 0) + (b.assists ?? 0) },
    { label: "Appearances", a: a.appearances, b: b.appearances },
    { label: "Minutes", a: a.minutes_played, b: b.minutes_played },
    { label: "Goals / 90", a: per90(a.goals ?? 0, a.minutes_played), b: per90(b.goals ?? 0, b.minutes_played), digits: 2 },
    { label: "Assists / 90", a: per90(a.assists ?? 0, a.minutes_played), b: per90(b.assists ?? 0, b.minutes_played), digits: 2 },
  ];
  const ta = pa.data?.season.totals;
  const tb = pb.data?.season.totals;
  const season: Row[] = [
    { label: "Starts", a: ta?.starts, b: tb?.starts },
    { label: "Goals", a: ta?.goals, b: tb?.goals },
    { label: "Assists", a: ta?.assists, b: tb?.assists },
    { label: "Shots", a: ta?.shots, b: tb?.shots },
    { label: "On target", a: ta?.shots_on_target, b: tb?.shots_on_target },
    { label: "Yellow cards", a: ta?.yellow_cards, b: tb?.yellow_cards, lowerIsBetter: true },
    { label: "Red cards", a: ta?.red_cards, b: tb?.red_cards, lowerIsBetter: true },
  ];
  const sameLeague = a.league && a.league === b.league;

  return (
    <div className="fixed inset-0 z-50 bg-cohere-ink/50 flex items-center justify-center p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label={`Compare ${a.name} and ${b.name}`}>
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white rounded-lg shadow-xl p-5 sm:p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div className="grid grid-cols-2 gap-4 flex-1 min-w-0">
            <Header p={a} align="left" />
            <Header p={b} align="right" />
          </div>
          <button type="button" onClick={onClose} className="p-1 text-cohere-slate hover:text-cohere-primary" aria-label="Close comparison">
            <X size={18} />
          </button>
        </div>

        <section>
          <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-cohere-slate border-b border-cohere-hairline pb-1.5 mb-1">
            {sameLeague ? a.league : "League"} this season
          </h3>
          {league.map((r) => (
            <CompareRow key={r.label} row={r} />
          ))}
          {!sameLeague && <p className="text-[11px] text-cohere-slate mt-1">Different leagues: each player&apos;s numbers are from their own league.</p>}
        </section>

        <section>
          <h3 className="text-[11px] font-mono font-bold uppercase tracking-wider text-cohere-slate border-b border-cohere-hairline pb-1.5 mb-1">
            All competitions this season
          </h3>
          {(pa.loading || pb.loading) && !(ta && tb) ? (
            <p className="text-sm text-cohere-slate py-3">Loading season totals…</p>
          ) : pa.error || pb.error ? (
            <p className="text-sm text-cohere-slate py-3">Season totals couldn&apos;t be loaded right now.</p>
          ) : (
            season.map((r) => <CompareRow key={r.label} row={r} />)
          )}
        </section>
        <p className="text-[11px] font-mono text-cohere-slate">Source: ESPN. Minutes come from ESPN&apos;s stats feed and may be missing for some players.</p>
      </div>
    </div>
  );
}
