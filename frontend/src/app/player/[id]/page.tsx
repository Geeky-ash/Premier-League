"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  User,
  Shield,
  RotateCcw,
  Clock,
  Sparkles,
  TrendingUp,
  Activity,
  Award,
} from "lucide-react";
import { fetchGlobalPlayerStats, PlayerProfileStatsResponse } from "@/lib/api";
import { getGlobalClubCrest, getPlayerPhoto } from "@/lib/logos";
import GoalShotMap, { ShotEvent } from "@/components/GoalShotMap";

export default function PlayerProfilePage() {
  const params = useParams();
  const rawId = (params?.id as string) || "lamine-yamal";

  const [data, setData] = useState<PlayerProfileStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Filter state
  const [selectedComps, setSelectedComps] = useState<Record<string, boolean>>({
    "Champions League": true,
    "La Liga": true,
    "UEFA Nations League": true,
    "Trofeo Joan Gamper": true,
    "World Cup": true,
    "Friendly International": true,
    "Copa Del Rey": true,
    "Super Cup": false,
    "WC Qualification Europe": false,
  });
  const [venue, setVenue] = useState<"all" | "home" | "away">("all");
  const [startedGame, setStartedGame] = useState(false);
  const [historySize, setHistorySize] = useState("last_75");

  useEffect(() => {
    setLoading(true);
    fetchGlobalPlayerStats(rawId, startedGame, historySize)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [rawId, startedGame, historySize]);

  const toggleComp = (comp: string) => {
    setSelectedComps((prev) => ({
      ...prev,
      [comp]: prev[comp] === false ? true : false,
    }));
  };

  const resetFilters = () => {
    setSelectedComps({
      "Champions League": true,
      "La Liga": true,
      "UEFA Nations League": true,
      "Trofeo Joan Gamper": true,
      "World Cup": true,
      "Friendly International": true,
      "Copa Del Rey": true,
      "Super Cup": false,
      "WC Qualification Europe": false,
    });
    setVenue("all");
    setStartedGame(false);
    setHistorySize("last_75");
  };

  const filteredHistory = (data?.match_history || []).filter((m) => {
    if (selectedComps[m.comp] === false) return false;
    if (venue === "home" && m.venue !== "H") return false;
    if (venue === "away" && m.venue !== "A") return false;
    return true;
  });

  // Derive deterministic shot coordinates for this player from filtered match history
  const playerShots: ShotEvent[] = filteredHistory
    .filter((m) => m.shots > 0 || m.goals > 0)
    .slice(0, 8)
    .map((m, idx) => {
      const outcome: ShotEvent["outcome"] =
        m.goals > 0
          ? "GOAL"
          : m.sot > 0
          ? idx % 3 === 0
            ? "POST"
            : "SAVED"
          : idx % 2 === 0
          ? "WIDE"
          : "BLOCKED";
      const inGoalX = 240 + ((idx * 137) % 520);
      const inGoalY = outcome === "WIDE" ? 95 : outcome === "POST" ? 132 : 175 + ((idx * 71) % 210);
      return {
        id: idx + 1,
        player: data?.player.name || rawId,
        team: data?.player.club || "Club",
        minute: Math.min(89, 12 + idx * 10),
        half: idx % 2 === 0 ? "1H" : "2H",
        outcome,
        x: inGoalX,
        y: inGoalY,
        xg: Number((0.12 + ((m.sot + m.goals) * 0.09) % 0.55).toFixed(2)),
        psxg: Number((outcome === "GOAL" ? 0.68 + (idx % 3) * 0.08 : 0.24 + (idx % 4) * 0.11).toFixed(2)),
        distanceMeters: Number((8.5 + (idx % 6) * 2.1).toFixed(1)),
        velocityKmh: Number((82 + (idx % 5) * 6.4).toFixed(1)),
        trajectoryAngle: idx % 2 === 0 ? "Top Corner Vector" : "Low Driven Strike",
        bodyPart: idx % 4 === 3 ? "Left Foot" : "Right Foot",
      };
    });

  // Helper to render SVG Radar Polygon for the 10 metrics
  const renderRadarPolygon = (metrics: Record<string, number>) => {
    const keys = Object.keys(metrics);
    const totalAxes = keys.length || 7;
    const center = 140;
    const radius = 95;

    // Generate concentric rings
    const rings = [0.25, 0.5, 0.75, 1.0];

    // Compute polygon points from percentiles (0 to 100)
    const points = keys
      .map((k, i) => {
        const val = metrics[k] || 50;
        const angle = (Math.PI * 2 / totalAxes) * i - Math.PI / 2;
        const r = (val / 100) * radius;
        const x = center + r * Math.cos(angle);
        const y = center + r * Math.sin(angle);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

    return (
      <svg className="w-full max-w-[320px] aspect-square mx-auto" viewBox="0 0 280 280">
        {/* Background Grid Circles / Webs */}
        {rings.map((ring, idx) => (
          <circle
            key={idx}
            cx={center}
            cy={center}
            r={radius * ring}
            fill="none"
            stroke="#d9d9dd"
            strokeDasharray={idx < 3 ? "2 2" : "none"}
          />
        ))}

        {/* Axis Spokes */}
        {keys.map((_, i) => {
          const angle = (Math.PI * 2 / totalAxes) * i - Math.PI / 2;
          const x = center + radius * Math.cos(angle);
          const y = center + radius * Math.sin(angle);
          return (
            <line
              key={i}
              x1={center}
              y1={center}
              x2={x}
              y2={y}
              stroke="#e5e7eb"
            />
          );
        })}

        {/* Data Polygon */}
        <polygon
          points={points}
          fill="rgba(255, 119, 89, 0.18)"
          stroke="#ff7759"
          strokeWidth="2"
        />

        {/* Axis Data Points */}
        {keys.map((k, i) => {
          const val = metrics[k] || 50;
          const angle = (Math.PI * 2 / totalAxes) * i - Math.PI / 2;
          const r = (val / 100) * radius;
          const x = center + r * Math.cos(angle);
          const y = center + r * Math.sin(angle);
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r="3.5"
              fill="#ff7759"
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          );
        })}

        {/* Labels */}
        {keys.map((k, i) => {
          const angle = (Math.PI * 2 / totalAxes) * i - Math.PI / 2;
          const labelDist = radius + 22;
          const x = center + labelDist * Math.cos(angle);
          const y = center + labelDist * Math.sin(angle);
          return (
            <text
              key={i}
              x={x}
              y={y + 3}
              textAnchor="middle"
              className="fill-cohere-ink text-[9px] font-mono font-bold tracking-tight"
            >
              {k}
            </text>
          );
        })}
      </svg>
    );
  };

  return (
    <div className="space-y-6 animate-fade-in pb-16 font-body text-cohere-ink">
      {/* ── Player Hero Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-cohere-hairline pb-4">
        <div className="flex items-center gap-4">
          {/* Player Cutout Photo */}
          <div className="relative w-16 h-16 rounded-lg bg-cohere-soft-stone border border-cohere-hairline overflow-hidden shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={data?.player.photo || getPlayerPhoto(data?.player.name || rawId)}
              alt={data?.player.name || rawId}
              className="w-full h-full object-cover object-top"
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.src = "/fallback-player-avatar.svg";
              }}
            />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-display font-medium tracking-tight text-cohere-primary flex items-center gap-2">
              <span>{data?.player.name || "Lamine Yamal"}</span>
              <span className="text-base">{data?.player.flag || "⚽"}</span>
            </h1>
            <div className="flex items-center gap-2 text-xs text-cohere-slate mt-1 font-mono">
              <span className="chip-coral font-bold text-[11px]">
                {data?.player.position || "Midfielder"}
              </span>
              <span>•</span>
              <div className="flex items-center gap-1.5">
                <div className="relative w-4 h-4 shrink-0">
                  <Image
                    src={getGlobalClubCrest(data?.player.club || "FC Barcelona")}
                    alt={data?.player.club || "FC Barcelona"}
                    fill
                    className="object-contain"
                    unoptimized
                  />
                </div>
                <span className="font-semibold text-cohere-ink">{data?.player.club || "FC Barcelona"}</span>
              </div>
              {data?.source === "espn_live" && (
                <span className="px-2 py-0.5 rounded bg-[#edfce9] text-[#003c33] text-[10px] font-bold">
                  LIVE TELEMETRY
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Live Season KPI Pill or Scouting Tier */}
        {data?.season_stats ? (
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 bg-cohere-soft-stone p-2.5 rounded-lg border border-cohere-hairline font-mono text-center">
            {[
              { label: "Starts", val: data.season_stats.starts },
              { label: "Goals", val: data.season_stats.goals },
              { label: "Assists", val: data.season_stats.assists },
              { label: "Shots", val: data.season_stats.shots },
              { label: "SoT", val: data.season_stats.shots_on_target },
              { label: "YC", val: data.season_stats.yellow_cards },
            ].map((k) => (
              <div key={k.label} className="px-2 py-1 bg-white rounded border border-cohere-hairline">
                <div className="text-[9px] text-cohere-muted uppercase">{k.label}</div>
                <div className="text-xs font-bold text-cohere-primary">{k.val}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-2 bg-cohere-soft-stone p-2.5 rounded-lg border border-cohere-hairline font-mono">
            <Award size={18} className="text-cohere-coral" />
            <div>
              <div className="text-[10px] text-cohere-muted uppercase font-bold">Scouting Tier</div>
              <div className="text-xs font-bold text-cohere-primary">Top 2% Worldwide Attacker</div>
            </div>
          </div>
        )}
      </div>

      {/* ── 2-Column: Filters (Left) + Radar Chart (Right) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Multi-Filter Control Panel */}
        <div className="lg:col-span-8 space-y-5">
          <div className="p-4 rounded-lg bg-cohere-soft-stone border border-cohere-hairline space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              {/* COMPETITIONS Checklist */}
              <div className="sm:col-span-2">
                <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-cohere-muted mb-2">
                  Competitions
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    data?.competitions || [
                      "Champions League",
                      "La Liga",
                      "UEFA Nations League",
                      "Trofeo Joan Gamper",
                      "World Cup",
                      "Friendly International",
                      "Copa Del Rey",
                    ]
                  ).map((comp) => {
                    const active = selectedComps[comp] !== false;
                    return (
                      <button
                        key={comp}
                        type="button"
                        onClick={() => toggleComp(comp)}
                        className={`flex items-center gap-1.5 px-3 py-1 rounded-pill text-xs font-mono font-bold transition-all ${
                          active
                            ? "bg-cohere-primary text-white"
                            : "bg-white text-cohere-slate border border-cohere-hairline"
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-cohere-coral" />
                        <span>{comp}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* VENUE & OTHER */}
              <div className="space-y-3 font-mono">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-cohere-muted mb-1.5">
                    Venue
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVenue(venue === "home" ? "all" : "home")}
                      className={`px-3 py-1 rounded-pill text-xs font-bold transition-all ${
                        venue === "home" || venue === "all"
                          ? "bg-cohere-primary text-white"
                          : "bg-white text-cohere-slate border border-cohere-hairline"
                      }`}
                    >
                      Home
                    </button>
                    <button
                      type="button"
                      onClick={() => setVenue(venue === "away" ? "all" : "away")}
                      className={`px-3 py-1 rounded-pill text-xs font-bold transition-all ${
                        venue === "away" || venue === "all"
                          ? "bg-cohere-primary text-white"
                          : "bg-white text-cohere-slate border border-cohere-hairline"
                      }`}
                    >
                      Away
                    </button>
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-cohere-muted mb-1.5">
                    Other
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium text-cohere-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={startedGame}
                      onChange={(e) => setStartedGame(e.target.checked)}
                      className="rounded-xs accent-[#ff7759] cursor-pointer"
                    />
                    <span>Started game</span>
                  </label>
                </div>

                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-cohere-muted mb-1.5">
                    History
                  </div>
                  <select
                    value={historySize}
                    onChange={(e) => setHistorySize(e.target.value)}
                    className="w-full px-3 py-1.5 rounded-sm bg-white border border-cohere-hairline text-xs text-cohere-ink font-bold outline-none cursor-pointer"
                  >
                    <option value="last_10">Last 10 games</option>
                    <option value="last_20">Last 20 games</option>
                    <option value="last_30">Last 30 games</option>
                    <option value="last_50">Last 50 games</option>
                    <option value="last_75">Last 75 games</option>
                    <option value="full">Full Seasons</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-[10px] font-bold text-cohere-slate hover:text-cohere-coral flex items-center gap-1 transition-colors"
                >
                  <RotateCcw size={10} /> RESET ALL FILTERS
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Radar Performance Polygon */}
        <div className="lg:col-span-4 cohere-card-white p-4">
          <div className="flex items-center justify-between pb-2 border-b border-cohere-hairline font-mono">
            <span className="text-xs font-bold uppercase tracking-wider text-cohere-primary">
              Percentile Radar
            </span>
            <span className="text-[10px] text-cohere-coral font-bold">vs Top European Wings</span>
          </div>

          <div className="py-2">
            {data?.radar ? (
              renderRadarPolygon(data.radar)
            ) : (
              <div className="h-56 flex items-center justify-center text-xs text-cohere-muted font-mono">
                Loading radar visualization...
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Optical Goal Frame Shot Map (Stitch Visualizer) ── */}
      <div className="mt-8">
        <GoalShotMap
          shots={playerShots.length > 0 ? playerShots : undefined}
          title={`${data?.player.name || "Player"} — Goal Frame Shot Map`}
          subtitle="Post-Shot Frame Vector Projection & 7.32m x 2.44m Spatial Telemetry"
        />
      </div>

      {/* ── Match Log Timeline Ribbon (Bottom) ── */}
      <div className="cohere-card-white overflow-hidden p-0">
        <div className="px-4 py-3 bg-cohere-soft-stone border-b border-cohere-hairline flex items-center justify-between font-mono">
          <span className="text-xs font-bold uppercase tracking-wider text-cohere-primary">
            Match Log Timeline &amp; Ratings Ribbon
          </span>
          <span className="text-[11px] text-cohere-slate font-bold">
            Showing {filteredHistory.length} out of {data?.match_history.length || 0} games
          </span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-cohere-muted text-xs font-mono">
            Loading match performance ribbon...
          </div>
        ) : filteredHistory.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="text-xs font-mono text-cohere-muted">
              No appearances match the active competition/venue filters.
            </div>
            <button
              type="button"
              onClick={resetFilters}
              className="button-pill-outline text-[11px]"
            >
              Reset All Filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto p-4">
            <div className="flex gap-2 min-w-max pb-2">
              {filteredHistory.map((m, idx) => (
                <div
                  key={idx}
                  className="flex flex-col items-center justify-between w-14 p-2 rounded-sm bg-cohere-soft-stone/40 border border-cohere-hairline hover:border-cohere-coral transition-all text-center space-y-1.5"
                >
                  {/* Date */}
                  <span className="text-[10px] font-mono font-bold text-cohere-slate leading-tight">
                    {m.date}
                  </span>

                  {/* Opponent Crest */}
                  <div className="relative w-6 h-6 shrink-0 my-0.5">
                    <Image
                      src={getGlobalClubCrest(m.opponent)}
                      alt={m.opponent}
                      fill
                      className="object-contain"
                      unoptimized
                    />
                  </div>

                  {/* Result Score Pill */}
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                      m.result === "W"
                        ? "bg-cohere-deep-green text-white"
                        : m.result === "L"
                        ? "bg-cohere-coral text-white"
                        : "bg-cohere-slate text-white"
                    }`}
                  >
                    {m.score}
                  </span>

                  {/* Minutes */}
                  <span className="text-[9px] font-mono font-bold px-1 rounded bg-white text-cohere-slate border border-cohere-hairline">
                    {m.min}&apos;
                  </span>

                  {/* Rating */}
                  <span className="text-[10px] font-mono font-bold text-cohere-coral pt-1 border-t border-cohere-hairline w-full">
                    {m.rating.toFixed(1)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
