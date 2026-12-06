"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { X, Users, BarChart3, Clock, MapPin, Shield, ArrowUpRight } from "lucide-react";
import { fetchLiveMatchDetail, LiveMatchDetailResponse, LiveScoreboardMatch, matchStatusLabel } from "@/lib/api";

interface Props {
  match: LiveScoreboardMatch | null;
  open: boolean;
  onClose: () => void;
}

export default function LiveScorecardModal({ match, open, onClose }: Props) {
  const [detail, setDetail] = useState<LiveMatchDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<"timeline" | "stats" | "lineups">("timeline");

  useEffect(() => {
    if (!open || !match) {
      setDetail(null);
      return;
    }
    setLoading(true);
    setTab("timeline");
    fetchLiveMatchDetail(match.id, match.espn_league || "all")
      .then(setDetail)
      .catch(() => setDetail(null))
      .finally(() => setLoading(false));
  }, [open, match]);

  if (!open || !match) return null;

  const homeName = detail?.home.name || match.home_team;
  const awayName = detail?.away.name || match.away_team;
  const homeScore = detail?.home.score ?? (match.home_score !== null ? String(match.home_score) : null);
  const awayScore = detail?.away.score ?? (match.away_score !== null ? String(match.away_score) : null);
  const state = detail?.status_state || match.status_state;

  const homeStarters = (detail?.rosters.home || []).filter((p) => p.starter);
  const homeSubs = (detail?.rosters.home || []).filter((p) => !p.starter);
  const awayStarters = (detail?.rosters.away || []).filter((p) => p.starter);
  const awaySubs = (detail?.rosters.away || []).filter((p) => !p.starter);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[88vh] bg-white rounded-xl border border-cohere-hairline shadow-2xl overflow-hidden flex flex-col font-body text-cohere-ink animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Competition Header */}
        <div className="px-6 py-4 bg-cohere-primary text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                state === "live"
                  ? "bg-cohere-coral text-white animate-pulse"
                  : state === "completed"
                  ? "bg-cohere-deep-green text-white"
                  : "bg-white/15 text-white"
              }`}
            >
              {state === "upcoming" ? matchStatusLabel(match) : detail?.status_detail || match.status_label}
            </span>
            <span className="font-mono text-xs text-white/80 truncate">
              {detail?.league || match.league_name}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close scorecard"
            className="p-1.5 rounded-full hover:bg-white/10 text-white/80 hover:text-white transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scoreboard Hero */}
        <div className="px-6 py-5 bg-cohere-soft-stone border-b border-cohere-hairline shrink-0">
          <div className="grid grid-cols-7 items-center gap-3">
            <div className="col-span-3 flex items-center gap-3 min-w-0">
              {match.home_logo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={detail?.home.logo || match.home_logo}
                  alt={homeName}
                  className="w-11 h-11 object-contain shrink-0"
                />
              )}
              <div className="min-w-0">
                <Link
                  href={`/team/${homeName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                  onClick={onClose}
                  className="font-display text-lg font-bold text-cohere-primary hover:text-cohere-coral transition-colors block truncate"
                >
                  {homeName}
                </Link>
                <span className="text-[10px] font-mono uppercase text-cohere-muted">Home Side</span>
              </div>
            </div>

            <div className="col-span-1 flex flex-col items-center justify-center">
              {homeScore !== null && awayScore !== null ? (
                <div className="text-3xl font-display font-bold text-cohere-primary tracking-tight whitespace-nowrap">
                  {homeScore} – {awayScore}
                </div>
              ) : (
                <div className="text-lg font-mono font-bold text-cohere-coral">VS</div>
              )}
            </div>

            <div className="col-span-3 flex items-center justify-end gap-3 text-right min-w-0">
              <div className="min-w-0">
                <Link
                  href={`/team/${awayName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                  onClick={onClose}
                  className="font-display text-lg font-bold text-cohere-primary hover:text-cohere-coral transition-colors block truncate"
                >
                  {awayName}
                </Link>
                <span className="text-[10px] font-mono uppercase text-cohere-muted">Away Side</span>
              </div>
              {match.away_logo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={detail?.away.logo || match.away_logo}
                  alt={awayName}
                  className="w-11 h-11 object-contain shrink-0"
                />
              )}
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-cohere-hairline flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-cohere-slate">
            <span className="flex items-center gap-1.5">
              <MapPin size={12} className="text-cohere-coral" />
              {detail?.venue || match.venue}
              {detail?.attendance ? ` • Att: ${detail.attendance.toLocaleString()}` : ""}
            </span>
            <span className="flex items-center gap-1.5">
              <Shield size={12} className="text-cohere-primary" />
              Official: {detail?.referee || match.referee_name}
            </span>
          </div>
        </div>

        {/* Sub-Navigation Tabs */}
        <div className="px-6 py-2.5 bg-white border-b border-cohere-hairline flex items-center gap-2 shrink-0 overflow-x-auto">
          {[
            { id: "timeline", label: "Match Timeline", icon: Clock },
            { id: "stats", label: "Team Boxscore", icon: BarChart3 },
            { id: "lineups", label: "Lineups & Player Box", icon: Users },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as any)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-mono font-bold transition-colors whitespace-nowrap ${
                  tab === item.id
                    ? "bg-cohere-primary text-white"
                    : "bg-cohere-soft-stone text-cohere-ink hover:bg-cohere-hairline/50"
                }`}
              >
                <Icon size={13} />
                <span>{item.label}</span>
              </button>
            );
          })}

          <Link
            href={`/match-predictor?home=${encodeURIComponent(homeName)}&away=${encodeURIComponent(awayName)}`}
            onClick={onClose}
            className="ml-auto text-xs font-mono font-bold text-cohere-coral hover:underline flex items-center gap-1 whitespace-nowrap"
          >
            <span>Open ML Predictor</span>
            <ArrowUpRight size={13} />
          </Link>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {loading ? (
            <div className="py-12 text-center font-mono text-xs text-cohere-muted animate-pulse">
              Loading live official match scorecard &amp; boxscore telemetry...
            </div>
          ) : tab === "timeline" ? (
            <div className="space-y-2.5">
              {(detail?.timeline || []).length > 0 ? (
                detail!.timeline.map((ev, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg border border-cohere-hairline flex items-center justify-between gap-3 ${
                      ev.scoring_play ? "bg-[#edfce9] border-[#003c33]/20" : "bg-cohere-soft-stone/40"
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="px-2 py-0.5 rounded bg-cohere-primary text-white font-mono text-xs font-bold shrink-0">
                        {ev.clock || "•"}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-cohere-primary flex items-center gap-1.5">
                          <span>
                            {ev.scoring_play
                              ? "⚽"
                              : ev.card === "yellow"
                              ? "🟨"
                              : ev.card === "red"
                              ? "🟥"
                              : "🔄"}
                          </span>
                          <span>{ev.type}</span>
                          {ev.player && <span className="text-cohere-coral">• {ev.player}</span>}
                        </div>
                        <div className="text-[11px] text-cohere-slate truncate">{ev.text}</div>
                      </div>
                    </div>
                    <span className="font-mono text-[10px] uppercase font-bold px-2 py-0.5 rounded bg-white border border-cohere-hairline text-cohere-slate shrink-0">
                      {ev.side === "home" ? detail?.home.abbr || match.home_abbr : detail?.away.abbr || match.away_abbr}
                    </span>
                  </div>
                ))
              ) : match.goals.length > 0 ? (
                match.goals.map((g, idx) => (
                  <div
                    key={idx}
                    className="p-3 rounded-lg bg-[#edfce9] border border-[#003c33]/20 flex items-center justify-between text-xs"
                  >
                    <span className="font-bold text-cohere-primary">
                      ⚽ {g.player} {g.clock}
                    </span>
                    <span className="font-mono text-[10px] uppercase text-cohere-slate">
                      {g.side === "home" ? homeName : awayName}
                    </span>
                  </div>
                ))
              ) : (
                <div className="py-10 text-center text-xs font-mono text-cohere-muted">
                  {state === "upcoming"
                    ? "Match has not kicked off yet — timeline events will populate live at kickoff."
                    : "No detailed timeline events recorded for this fixture yet."}
                </div>
              )}
            </div>
          ) : tab === "stats" ? (
            <div className="space-y-3">
              {(detail?.team_stats || []).length > 0 ? (
                detail!.team_stats.map((st) => {
                  const hNum = parseFloat(st.home) || 0;
                  const aNum = parseFloat(st.away) || 0;
                  const total = Math.max(hNum + aNum, 1);
                  const hPct = Math.round((hNum / total) * 100);
                  return (
                    <div key={st.key} className="space-y-1">
                      <div className="flex justify-between text-xs font-mono font-bold text-cohere-primary">
                        <span>{st.home}</span>
                        <span className="text-[11px] text-cohere-slate uppercase">{st.label}</span>
                        <span>{st.away}</span>
                      </div>
                      <div className="h-2 rounded-full bg-cohere-soft-stone overflow-hidden flex">
                        <div className="bg-cohere-deep-green h-full" style={{ width: `${hPct}%` }} />
                        <div className="bg-cohere-coral h-full flex-1" />
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-10 text-center text-xs font-mono text-cohere-muted">
                  Detailed match boxscore metrics become available once the match kicks off.
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {[
                { label: homeName, starters: homeStarters, subs: homeSubs },
                { label: awayName, starters: awayStarters, subs: awaySubs },
              ].map((side) => (
                <div key={side.label} className="space-y-3">
                  <div className="font-mono text-xs font-bold uppercase tracking-wider text-cohere-primary border-b border-cohere-hairline pb-1.5">
                    {side.label} ({side.starters.length} XI)
                  </div>
                  {side.starters.length === 0 ? (
                    <div className="text-xs font-mono text-cohere-muted py-4">
                      Official lineups not yet published for this match.
                    </div>
                  ) : (
                    <>
                      <div className="space-y-1.5">
                        {side.starters.map((p, idx) => (
                          <Link
                            key={`${p.id}-${idx}`}
                            href={`/player/${encodeURIComponent(p.id)}`}
                            onClick={onClose}
                            className="flex items-center justify-between px-2.5 py-1.5 rounded bg-cohere-soft-stone/50 hover:bg-cohere-soft-stone text-xs transition-colors group"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono text-[10px] font-bold text-cohere-muted w-5">
                                #{p.jersey}
                              </span>
                              <span className="font-semibold text-cohere-primary group-hover:text-cohere-coral truncate">
                                {p.name}
                              </span>
                              <span className="text-[10px] font-mono text-cohere-muted">{p.position}</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] font-mono shrink-0">
                              {Number(p.goals) > 0 && <span>⚽{p.goals}</span>}
                              {Number(p.assists) > 0 && <span>🅰️{p.assists}</span>}
                              {Number(p.yellow) > 0 && <span>🟨</span>}
                              {Number(p.red) > 0 && <span>🟥</span>}
                              {Number(p.shots) > 0 && (
                                <span className="text-cohere-slate">{p.shots}sh</span>
                              )}
                            </div>
                          </Link>
                        ))}
                      </div>

                      {side.subs.length > 0 && (
                        <div className="pt-2">
                          <div className="text-[10px] font-mono uppercase text-cohere-muted mb-1.5">
                            Substitutes ({side.subs.length})
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {side.subs.map((p, idx) => (
                              <Link
                                key={`${p.id}-sub-${idx}`}
                                href={`/player/${encodeURIComponent(p.id)}`}
                                onClick={onClose}
                                className="px-2 py-1 rounded bg-white border border-cohere-hairline hover:border-cohere-coral text-[11px] font-medium text-cohere-ink transition-colors"
                              >
                                #{p.jersey} {p.name}
                                {Number(p.goals) > 0 ? ` ⚽${p.goals}` : ""}
                              </Link>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
