"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { X, Sparkles, Swords, TrendingUp, CheckCircle2, ArrowUpRight, Sliders } from "lucide-react";
import { fetchLiveMatchPreview, MatchPreviewResponse } from "@/lib/api";
import { getGlobalClubCrest } from "@/lib/logos";
import OutcomeSignalCard from "@/components/OutcomeSignalCard";

interface Props {
  homeTeam: string | null;
  awayTeam: string | null;
  homeLogo?: string;
  awayLogo?: string;
  leagueSlug?: string;
  statusLabel?: string;
  open: boolean;
  onClose: () => void;
}

export default function MatchPreviewModal({
  homeTeam,
  awayTeam,
  homeLogo,
  awayLogo,
  leagueSlug = "all",
  statusLabel,
  open,
  onClose,
}: Props) {
  const [data, setData] = useState<MatchPreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !homeTeam || !awayTeam) {
      setData(null);
      return;
    }
    setLoading(true);
    setErr(null);
    fetchLiveMatchPreview(homeTeam, awayTeam, leagueSlug)
      .then(setData)
      .catch((e) => setErr(e?.message || "Could not load match prediction."))
      .finally(() => setLoading(false));
  }, [open, homeTeam, awayTeam, leagueSlug]);

  if (!open || !homeTeam || !awayTeam) return null;

  const pred = data?.prediction;
  const pHome = pred?.probabilities["Home Win"] ?? 0;
  const pDraw = pred?.probabilities["Draw"] ?? 0;
  const pAway = pred?.probabilities["Away Win"] ?? 0;

  const predictedLabel =
    pred?.predicted_outcome === "Home Win"
      ? `${homeTeam} Win`
      : pred?.predicted_outcome === "Away Win"
      ? `${awayTeam} Win`
      : pred?.predicted_outcome || "Simulating...";

  const homeForm = data?.club_form?.home;
  const awayForm = data?.club_form?.away;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] bg-white rounded-xl border border-cohere-hairline shadow-2xl overflow-hidden flex flex-col font-body text-cohere-ink animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="px-6 py-4 bg-cohere-primary text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="px-2.5 py-0.5 rounded bg-cohere-coral text-white font-mono text-[10px] font-bold uppercase flex items-center gap-1">
              <Sparkles size={11} /> AI Pre-Match Predictor
            </span>
            {statusLabel && (
              <span className="font-mono text-xs text-white/80 truncate">{statusLabel}</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close match predictor preview"
            className="p-1.5 rounded-full hover:bg-white/10 text-white/80 hover:text-white transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <div className="py-16 text-center space-y-2">
              <div className="w-6 h-6 border-2 border-cohere-coral border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="font-mono text-xs text-cohere-muted">
                Computing XGBoost outcome odds, live standings form, and squad player comparisons...
              </p>
            </div>
          ) : err ? (
            <div className="py-10 text-center text-xs font-mono text-red-600">{err}</div>
          ) : data && pred ? (
            <>
              {/* Club Matchup & Auto-Prediction Banner */}
              <div className="rounded-xl border border-cohere-hairline bg-cohere-soft-stone p-5 space-y-4">
                <div className="grid grid-cols-7 items-center gap-3">
                  <div className="col-span-3 flex items-center gap-3 min-w-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={homeLogo || getGlobalClubCrest(homeTeam)}
                      alt={homeTeam}
                      className="w-12 h-12 object-contain shrink-0 bg-white rounded-lg p-1.5 border border-cohere-hairline"
                    />
                    <div className="min-w-0">
                      <div className="font-display text-base sm:text-lg font-bold text-cohere-primary truncate">
                        {homeTeam}
                      </div>
                      <div className="font-mono text-[11px] text-cohere-slate truncate">
                        {homeForm?.rank ? `#${homeForm.rank} • ` : ""}
                        {homeForm?.ppg ?? "-"} PPG
                        {homeForm?.mp ? ` (${homeForm.w}W-${homeForm.d}D-${homeForm.l}L)` : ""}
                      </div>
                    </div>
                  </div>

                  <div className="col-span-1 text-center">
                    <div className="text-xs font-mono font-bold text-cohere-coral uppercase">VS</div>
                    {pred.projected_score && (
                      <div className="mt-1 px-2 py-0.5 rounded bg-white border border-cohere-hairline font-mono text-[11px] font-bold text-cohere-primary whitespace-nowrap">
                        {pred.projected_score.home_xg.toFixed(1)}–{pred.projected_score.away_xg.toFixed(1)} xG
                      </div>
                    )}
                  </div>

                  <div className="col-span-3 flex items-center justify-end gap-3 text-right min-w-0">
                    <div className="min-w-0">
                      <div className="font-display text-base sm:text-lg font-bold text-cohere-primary truncate">
                        {awayTeam}
                      </div>
                      <div className="font-mono text-[11px] text-cohere-slate truncate">
                        {awayForm?.rank ? `#${awayForm.rank} • ` : ""}
                        {awayForm?.ppg ?? "-"} PPG
                        {awayForm?.mp ? ` (${awayForm.w}W-${awayForm.d}D-${awayForm.l}L)` : ""}
                      </div>
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={awayLogo || getGlobalClubCrest(awayTeam)}
                      alt={awayTeam}
                      className="w-12 h-12 object-contain shrink-0 bg-white rounded-lg p-1.5 border border-cohere-hairline"
                    />
                  </div>
                </div>

                {/* Predicted Winner Highlight */}
                <div className="p-4 rounded-lg bg-[#0f241f] text-white flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-mono uppercase tracking-wider text-white/60">
                      Automatic Pre-Match Verdict
                    </div>
                    <div className="text-2xl font-display font-bold text-cohere-coral flex items-center gap-2 mt-0.5">
                      <span>{predictedLabel}</span>
                      <span className="text-sm font-mono text-white/80">({pred.confidence}%)</span>
                    </div>
                    <p className="text-xs text-white/80 mt-1">{data.why_headline}</p>
                  </div>
                  {pred.fair_odds && (
                    <div className="text-right font-mono text-xs shrink-0">
                      <div className="text-[10px] uppercase text-white/50">Model-Implied Odds</div>
                      <div className="mt-0.5 text-white font-bold">
                        1: {pred.fair_odds["Home Win"]} • X: {pred.fair_odds["Draw"]} • 2: {pred.fair_odds["Away Win"]}
                      </div>
                    </div>
                  )}
                </div>

                {/* 3-Way Probability Strip */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-mono font-bold">
                    <span className="text-cohere-coral">{homeTeam}: {pHome}%</span>
                    <span className="text-cohere-slate">Draw: {pDraw}%</span>
                    <span className="text-cohere-action-blue">{awayTeam}: {pAway}%</span>
                  </div>
                  <div className="h-3 rounded-full overflow-hidden bg-white border border-cohere-hairline flex">
                    <div className="bg-cohere-coral h-full transition-all" style={{ width: `${pHome}%` }} />
                    <div className="bg-cohere-slate/70 h-full transition-all" style={{ width: `${pDraw}%` }} />
                    <div className="bg-cohere-action-blue h-full transition-all" style={{ width: `${pAway}%` }} />
                  </div>
                </div>

                {/* Model lean with held-out track record and bookmaker comparison */}
                {pred.outcome_signal && (
                  <OutcomeSignalCard signal={pred.outcome_signal} modelInfo={pred.model_info} compact />
                )}
              </div>

              {/* Section 1: Why This Team Will Win */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary">
                  <TrendingUp size={15} className="text-cohere-coral" />
                  Why {pred.predicted_outcome === "Away Win" ? awayTeam : pred.predicted_outcome === "Home Win" ? homeTeam : "This Matchup"} Holds the Edge
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {data.why_factors.map((f) => (
                    <div
                      key={f.title}
                      className="p-3.5 rounded-lg border border-cohere-hairline bg-white space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-cohere-primary flex items-center gap-1.5">
                          <CheckCircle2 size={13} className="text-cohere-coral shrink-0" />
                          {f.title}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                            f.advantage_team === homeTeam
                              ? "bg-cohere-coral/15 text-cohere-coral"
                              : f.advantage_team === awayTeam
                              ? "bg-cohere-action-blue/15 text-cohere-action-blue"
                              : "bg-cohere-soft-stone text-cohere-slate"
                          }`}
                        >
                          {f.advantage_team === "Even" ? "Balanced" : `Edge: ${f.advantage_team}`}
                        </span>
                      </div>
                      <p className="text-xs text-cohere-body-muted leading-relaxed">{f.detail}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Section 2: Player-to-Player Comparison Duels */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-cohere-primary">
                    <Swords size={15} className="text-cohere-coral" />
                    Player-to-Player Key Battles &amp; Season Form
                  </div>
                  <span className="text-[11px] font-mono text-cohere-muted">Live Squad Stats Comparison</span>
                </div>

                <div className="space-y-2.5">
                  {data.player_duels.map((duel) => {
                    const hp = duel.home_player;
                    const ap = duel.away_player;
                    return (
                      <div
                        key={duel.duel_title}
                        className="p-3.5 rounded-lg border border-cohere-hairline bg-cohere-soft-stone/40 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                          <span className="font-bold uppercase text-cohere-primary">{duel.duel_title}</span>
                          <span className="text-cohere-slate">{duel.summary}</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-11 items-center gap-2">
                          {/* Home Player */}
                          <Link
                            href={`/player/${encodeURIComponent(hp.id)}`}
                            onClick={onClose}
                            className={`sm:col-span-5 p-2.5 rounded bg-white border flex items-center justify-between gap-2 hover:border-cohere-coral transition-colors ${
                              duel.edge === "home" ? "border-cohere-coral shadow-2xs" : "border-cohere-hairline"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-cohere-primary truncate flex items-center gap-1.5">
                                <span>{hp.name}</span>
                                <span className="text-[10px] font-mono text-cohere-muted">{hp.position}</span>
                              </div>
                              <div className="text-[11px] font-mono text-cohere-slate mt-0.5">
                                {hp.goals}G • {hp.assists}A • {hp.shots_on_target} SoT ({hp.appearances} apps)
                              </div>
                            </div>
                            <span className="px-2 py-1 rounded bg-cohere-coral/10 text-cohere-coral font-mono text-xs font-bold shrink-0">
                              {hp.form_score}
                            </span>
                          </Link>

                          <div className="sm:col-span-1 text-center font-mono text-[10px] font-bold text-cohere-muted">
                            VS
                          </div>

                          {/* Away Player */}
                          <Link
                            href={`/player/${encodeURIComponent(ap.id)}`}
                            onClick={onClose}
                            className={`sm:col-span-5 p-2.5 rounded bg-white border flex items-center justify-between gap-2 hover:border-cohere-action-blue transition-colors ${
                              duel.edge === "away" ? "border-cohere-action-blue shadow-2xs" : "border-cohere-hairline"
                            }`}
                          >
                            <span className="px-2 py-1 rounded bg-cohere-action-blue/10 text-cohere-action-blue font-mono text-xs font-bold shrink-0">
                              {ap.form_score}
                            </span>
                            <div className="min-w-0 text-right">
                              <div className="text-xs font-bold text-cohere-primary truncate flex items-center justify-end gap-1.5">
                                <span className="text-[10px] font-mono text-cohere-muted">{ap.position}</span>
                                <span>{ap.name}</span>
                              </div>
                              <div className="text-[11px] font-mono text-cohere-slate mt-0.5">
                                {ap.goals}G • {ap.assists}A • {ap.shots_on_target} SoT ({ap.appearances} apps)
                              </div>
                            </div>
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 bg-cohere-soft-stone border-t border-cohere-hairline flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] font-mono text-cohere-muted">
            Powered by Leakage-Free XGBoost + Live ESPN Standings &amp; Roster Telemetry
          </span>
          <Link
            href={`/match-predictor?home=${encodeURIComponent(homeTeam)}&away=${encodeURIComponent(awayTeam)}`}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-cohere-primary text-white text-xs font-mono font-bold hover:bg-cohere-primary/90 transition-colors"
          >
            <Sliders size={13} />
            <span>Open Full Predictor &amp; Custom Sliders</span>
            <ArrowUpRight size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}
