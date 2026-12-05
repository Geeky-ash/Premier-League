"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import {
  Compass,
  Shield,
  Layers,
  Info,
  Target,
} from "lucide-react";
import { fetchOppositionAgainst, fetchClubs, OppositionConcededTeam } from "@/lib/api";
import { getClubCrest } from "@/lib/logos";

const POSITIONS = ["ST", "LW", "RW", "CAM", "CM", "LB", "RB", "CB"];

/** Goals + assists conceded per game to players in this role (real 2025/26 data). */
const involvement = (s?: { goals_conceded_per_game: number; assists_conceded_per_game: number }) =>
  s ? Number((s.goals_conceded_per_game + s.assists_conceded_per_game).toFixed(2)) : 0;

export default function OppositionAgainstPage() {
  const [clubs, setClubs] = useState<string[]>([]);
  const [selectedClub, setSelectedClub] = useState<string>("Arsenal");
  const [teamData, setTeamData] = useState<OppositionConcededTeam | null>(null);
  const [selectedFormation, setSelectedFormation] = useState<string>("");
  const [highlightedPos, setHighlightedPos] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchClubs()
      .then((data) => {
        setClubs(data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedClub) return;
    setLoading(true);
    fetchOppositionAgainst(selectedClub)
      .then((res) => {
        const team = res as OppositionConcededTeam;
        setTeamData(team);
        const mostFaced = Object.entries(team.formations || {}).sort((a, b) => b[1].matches - a[1].matches)[0];
        setSelectedFormation(mostFaced ? mostFaced[0] : "");
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [selectedClub]);

  // Positional coordinates on a tactical football pitch layout
  const pitchCoords: Record<string, { top: string; left: string; label: string }> = {
    ST: { top: "18%", left: "50%", label: "Striker (ST)" },
    LW: { top: "25%", left: "18%", label: "Left Winger (LW)" },
    RW: { top: "25%", left: "82%", label: "Right Winger (RW)" },
    CAM: { top: "38%", left: "50%", label: "Attacking Mid (CAM)" },
    CM: { top: "54%", left: "50%", label: "Central Mid (CM)" },
    LB: { top: "72%", left: "20%", label: "Left Back (LB)" },
    CB: { top: "76%", left: "50%", label: "Centre Back (CB)" },
    RB: { top: "72%", left: "80%", label: "Right Back (RB)" },
  };

  const currentPosStat = highlightedPos && teamData ? teamData.positions[highlightedPos] : null;
  const formationsFaced = Object.entries(teamData?.formations || {})
    .sort((a, b) => b[1].matches - a[1].matches)
    .slice(0, 4);
  const formationStat = teamData?.formations[selectedFormation];
  const mostExposed = [...POSITIONS].sort(
    (a, b) => involvement(teamData?.positions[b]) - involvement(teamData?.positions[a])
  )[0];

  return (
    <div className="space-y-8 animate-fade-in font-body text-cohere-ink">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-cohere-coral">
            <Compass size={14} /> Opposition Analysis // Premier League {teamData?.season ?? "2025/26"}
          </div>
          <h2 className="text-3xl font-display font-medium text-cohere-primary tracking-tight mt-1 flex items-center gap-2">
            Opposition & Against Conceded Analytics
          </h2>
          <p className="text-sm text-cohere-body-muted mt-1 max-w-2xl">
            Real goals and assists each club conceded, by the scoring player&apos;s position and the formation the
            opponent used, plus shots and corners conceded. Sources: transfermarkt-datasets (CC0), football-data.co.uk.
          </p>
        </div>

        {/* Club Selector */}
        <div className="flex items-center gap-3 bg-white p-2.5 rounded-lg border border-cohere-hairline shrink-0 shadow-sm">
          <div className="w-10 h-10 rounded-sm bg-cohere-soft-stone border border-cohere-hairline p-1 flex items-center justify-center">
            <Image
              src={getClubCrest(selectedClub)}
              alt={selectedClub}
              width={30}
              height={30}
              unoptimized
            />
          </div>
          <div>
            <label className="text-[10px] font-mono font-bold text-cohere-muted uppercase block">
              Analyze Opponent
            </label>
            <select
              value={selectedClub}
              onChange={(e) => setSelectedClub(e.target.value)}
              className="bg-transparent text-sm font-bold text-cohere-primary cursor-pointer focus:outline-none"
            >
              {clubs.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Defensive KPI Banner */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="cohere-card-white">
          <div className="text-xs uppercase font-mono tracking-wider font-bold text-cohere-muted">Defensive Rating</div>
          <div className="text-2xl font-bold font-mono text-cohere-coral mt-1">
            {teamData ? `${teamData.overall_defensive_rating} / 10.0` : "—"}
          </div>
          <div className="text-xs text-cohere-slate mt-1">
            {teamData
              ? `${teamData.goals_conceded_per_game} goals conceded per game over ${teamData.matches} matches (10 = league's fewest)`
              : "Goals conceded per game, scaled across the league"}
          </div>
        </div>
        <div className="cohere-card-white">
          <div className="text-xs uppercase font-mono tracking-wider font-bold text-cohere-muted">Shots Conceded</div>
          <div className="text-2xl font-bold font-mono text-cohere-action-blue mt-1">
            {teamData?.shots_conceded_per_game !== undefined ? `${teamData.shots_conceded_per_game} / game` : "—"}
          </div>
          <div className="text-xs text-cohere-slate mt-1">
            {teamData?.shots_on_target_conceded_per_game !== undefined
              ? `${teamData.shots_on_target_conceded_per_game} on target, ${teamData.corners_conceded_per_game} corners per game`
              : "Not available for this club"}
          </div>
        </div>
        <div className="cohere-card-white">
          <div className="text-xs uppercase font-mono tracking-wider font-bold text-cohere-muted">Most Exposed Position</div>
          <div className="text-2xl font-bold text-cohere-primary mt-1">
            {teamData ? pitchCoords[mostExposed]?.label : "—"}
          </div>
          <div className="text-xs text-cohere-slate mt-1">
            {teamData
              ? `${involvement(teamData.positions[mostExposed])} goals + assists conceded per game to this role`
              : "Most goals + assists conceded per game"}
          </div>
        </div>
      </div>

      {/* Tactical Pitch & Heatmap Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Pitch Diagram (7 cols) */}
        <div className="lg:col-span-7 product-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider flex items-center gap-1.5">
              <Layers size={14} className="text-cohere-coral" />
              <span>Goals + Assists Conceded by Position</span>
            </div>
            {/* Formation Pills: opponents' most-used formations */}
            <div className="flex gap-1.5 bg-white p-1 rounded-pill border border-cohere-hairline">
              {formationsFaced.map(([fmt]) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setSelectedFormation(fmt)}
                  className={`px-3 py-1 text-xs font-mono font-bold rounded-pill transition-all ${
                    selectedFormation === fmt
                      ? "bg-cohere-primary text-white"
                      : "text-cohere-muted hover:text-cohere-ink"
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>

          {/* Interactive Pitch Board */}
          <div className="relative w-full aspect-[4/3] rounded-lg overflow-hidden border border-cohere-deep-green/40 bg-[#003c33] shadow-md">
            {/* Pitch Markings */}
            <div className="absolute inset-4 border border-white/25 rounded-md pointer-events-none" />
            <div className="absolute top-4 left-1/2 -translate-x-1/2 w-48 h-24 border border-white/25 border-t-0 rounded-b-md pointer-events-none" />
            <div className="absolute top-4 left-1/2 -translate-x-1/2 w-20 h-10 border border-white/25 border-t-0 rounded-b-sm pointer-events-none" />
            <div className="absolute top-1/2 left-4 right-4 h-px bg-white/25 -translate-y-1/2 pointer-events-none" />
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-32 h-32 rounded-full border border-white/25 pointer-events-none" />
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 w-48 h-24 border border-white/25 border-b-0 rounded-t-md pointer-events-none" />

            {/* Position Nodes */}
            {POSITIONS.map((pos) => {
              const coords = pitchCoords[pos];
              if (!coords) return null;
              const posStat = teamData?.positions[pos];
              const score = involvement(posStat);
              const isSelected = highlightedPos === pos;

              // Color badge by goals + assists conceded per game to this role
              const bgColor =
                score >= 0.4
                  ? "bg-cohere-coral text-white"
                  : score >= 0.15
                  ? "bg-white text-cohere-primary"
                  : "bg-cohere-pale-green text-cohere-deep-green";

              return (
                <button
                  key={pos}
                  type="button"
                  style={{ top: coords.top, left: coords.left }}
                  onClick={() => setHighlightedPos(isSelected ? null : pos)}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 transition-all group z-10 ${
                    isSelected ? "scale-125 ring-4 ring-white" : "hover:scale-110"
                  }`}
                  title={`${coords.label}: ${score} goals + assists conceded per game`}
                >
                  <div
                    className={`w-10 h-10 rounded-full flex flex-col items-center justify-center font-bold font-mono text-xs shadow-md border border-white/40 transition-transform ${bgColor}`}
                  >
                    <span>{pos}</span>
                  </div>
                  <div className="text-[9px] font-mono font-bold text-white bg-cohere-primary/90 px-1 rounded mt-0.5 tracking-tight border border-white/20 whitespace-nowrap">
                    {posStat ? `${score} G+A` : ""}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-xs text-cohere-slate pt-1 font-mono">
            <span>
              {formationStat
                ? `vs ${selectedFormation}: ${formationStat.goals_conceded_per_game} goals conceded per game (${formationStat.matches} matches)`
                : "Click any position to see what this club conceded to it"}
            </span>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-cohere-coral" /> 0.4+ G+A / game
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-white border border-cohere-hairline" /> 0.15–0.4
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-cohere-pale-green border border-cohere-deep-green/30" /> under 0.15
              </span>
            </div>
          </div>
        </div>

        {/* Positional Inspector Panel (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="cohere-card-white p-5">
            <div className="flex items-center justify-between pb-3 border-b border-cohere-hairline">
              <div className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider flex items-center gap-1.5">
                <Target size={14} className="text-cohere-coral" />
                <span>
                  {highlightedPos
                    ? pitchCoords[highlightedPos]?.label
                    : "Select Position on Pitch"}
                </span>
              </div>
              {highlightedPos && (
                <button
                  type="button"
                  onClick={() => setHighlightedPos(null)}
                  className="text-[11px] font-mono text-cohere-coral hover:underline"
                >
                  Clear
                </button>
              )}
            </div>

            {currentPosStat ? (
              <div className="mt-4 space-y-4">
                <div className="p-3.5 rounded-lg bg-cohere-soft-stone border border-cohere-hairline flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-mono text-cohere-muted uppercase font-bold">
                      Goals + assists conceded
                    </span>
                    <div className="text-2xl font-bold font-mono text-cohere-coral">
                      {involvement(currentPosStat)} / game
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-bold text-cohere-primary">Season totals</span>
                    <div className="text-[11px] text-cohere-coral font-medium">
                      {currentPosStat.goals_conceded_total} goals, {currentPosStat.assists_conceded_total} assists
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  {[
                    { label: "Goals conceded to this position", value: currentPosStat.goals_conceded_per_game, color: "bg-cohere-coral" },
                    { label: "Assists conceded to this position", value: currentPosStat.assists_conceded_per_game, color: "bg-cohere-action-blue" },
                  ].map((row) => (
                    <div key={row.label} className="p-3 rounded-sm bg-cohere-soft-stone/40 border border-cohere-hairline">
                      <div className="flex justify-between text-xs mb-1.5">
                        <span className="text-cohere-ink font-medium">{row.label}</span>
                        <span className="font-bold font-mono text-cohere-primary">{row.value} / game</span>
                      </div>
                      <div className="w-full bg-cohere-soft-stone h-2 rounded-full overflow-hidden">
                        <div className={`${row.color} h-full rounded-full`} style={{ width: `${Math.min(100, row.value * 200)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-cohere-muted space-y-2">
                <Info size={24} className="mx-auto text-cohere-slate opacity-60" />
                <p>Click on ST, LW, RW, CAM, CM, LB, CB, or RB on the pitch to see goals and assists conceded to that role.</p>
              </div>
            )}
          </div>

          {/* All Positions Overview List */}
          <div className="cohere-card-white p-4">
            <div className="text-xs font-mono font-bold text-cohere-primary uppercase tracking-wider mb-2.5">
              Conceded by Position (goals + assists per game)
            </div>
            <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
              {[...POSITIONS]
                .sort((a, b) => involvement(teamData?.positions[b]) - involvement(teamData?.positions[a]))
                .map((p) => {
                const s = teamData?.positions[p];
                if (!s) return null;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setHighlightedPos(p)}
                    className={`w-full p-2 rounded-sm text-left flex items-center justify-between transition-colors border ${
                      highlightedPos === p
                        ? "bg-cohere-soft-stone border-cohere-coral"
                        : "bg-white border-cohere-hairline hover:bg-cohere-soft-stone/40"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-cohere-primary w-7 text-center rounded bg-cohere-soft-stone py-0.5 border border-cohere-hairline">
                        {p}
                      </span>
                      <span className="text-xs text-cohere-ink font-medium">
                        {pitchCoords[p]?.label.split(" ")[0]}
                      </span>
                    </div>
                    <div className="text-right flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-cohere-primary">{s.goals_conceded_total} G</span>
                      <span className="text-[10px] font-mono font-bold text-cohere-coral px-1.5 py-0.5 rounded bg-cohere-soft-stone border border-cohere-coral/30">
                        {involvement(s)} / gm
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
