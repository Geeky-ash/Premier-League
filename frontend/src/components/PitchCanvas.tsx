"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { Play, Pause, Flame, Crosshair } from "lucide-react";
import type { PitchLineupSlot } from "@/lib/api";

export interface PitchPlayer {
  id: string | number;
  name: string;
  number: number;
  team: "home" | "away";
  teamName: string;
  position: string;
  zone_label: string;
  xPercent: number; // 0 to 100%
  yPercent: number; // 0 to 100%
  heat_weight: number;
  form_score: number;
  stats: string;
}

const DEFAULT_HOME_PLAYERS: PitchPlayer[] = [
  { id: "h1", name: "Sánchez", number: 1, team: "home", teamName: "Chelsea", position: "GK", zone_label: "Goalkeeper Box", xPercent: 6.5, yPercent: 50, heat_weight: 0.7, form_score: 74, stats: "Pass Acc: 84% | Saves: 4" },
  { id: "h2", name: "Cucurella", number: 3, team: "home", teamName: "Chelsea", position: "LB", zone_label: "Left Flank Defensive Third", xPercent: 22, yPercent: 18, heat_weight: 0.85, form_score: 78, stats: "Recoveries: 6 | Crosses: 2" },
  { id: "h3", name: "Colwill", number: 6, team: "home", teamName: "Chelsea", position: "CB", zone_label: "Left Center-Back Zone", xPercent: 19, yPercent: 38, heat_weight: 0.8, form_score: 77, stats: "Prog Passes: 7 | Long: 5/6" },
  { id: "h4", name: "Fofana", number: 29, team: "home", teamName: "Chelsea", position: "CB", zone_label: "Right Center-Back Zone", xPercent: 19, yPercent: 62, heat_weight: 0.8, form_score: 76, stats: "Interceptions: 3 | Duels: 7/8" },
  { id: "h5", name: "Gusto", number: 27, team: "home", teamName: "Chelsea", position: "RB", zone_label: "Right Flank Defensive Third", xPercent: 22, yPercent: 82, heat_weight: 0.85, form_score: 78, stats: "Tackles: 4/5 | 9.1km" },
  { id: "h6", name: "Caicedo", number: 25, team: "home", teamName: "Chelsea", position: "DM", zone_label: "Deep Pivot & Central Corridor", xPercent: 33, yPercent: 44, heat_weight: 1.0, form_score: 82, stats: "Duels Won: 9 | Tackles: 5" },
  { id: "h7", name: "Enzo", number: 8, team: "home", teamName: "Chelsea", position: "CM", zone_label: "Right Central Half-Space", xPercent: 36, yPercent: 66, heat_weight: 0.95, form_score: 80, stats: "Pass Acc: 91% | Key Passes: 3" },
  { id: "h8", name: "Palmer", number: 10, team: "home", teamName: "Chelsea", position: "AM", zone_label: "Zone 14 / Attacking Pocket", xPercent: 44.5, yPercent: 48, heat_weight: 1.35, form_score: 92, stats: "xG: 0.79 | Key Passes: 4" },
  { id: "h9", name: "Neto", number: 7, team: "home", teamName: "Chelsea", position: "LW", zone_label: "Left Wing & Final Third", xPercent: 46.5, yPercent: 16, heat_weight: 1.05, form_score: 81, stats: "Sprints: 24 | Crosses: 3" },
  { id: "h10", name: "Jackson", number: 15, team: "home", teamName: "Chelsea", position: "ST", zone_label: "Penalty Box & Central Spearhead", xPercent: 48.5, yPercent: 50, heat_weight: 1.15, form_score: 84, stats: "Goals: 1 | Pressures: 18" },
  { id: "h11", name: "Madueke", number: 11, team: "home", teamName: "Chelsea", position: "RW", zone_label: "Right Half-Space & Byline", xPercent: 46.5, yPercent: 84, heat_weight: 1.1, form_score: 82, stats: "Take-ons: 3/4 | Shots: 2" },
];

const DEFAULT_AWAY_PLAYERS: PitchPlayer[] = [
  { id: "a1", name: "Raya", number: 22, team: "away", teamName: "Arsenal", position: "GK", zone_label: "Goalkeeper Box", xPercent: 93.5, yPercent: 50, heat_weight: 0.7, form_score: 77, stats: "Pass Acc: 78% | Saves: 3" },
  { id: "a2", name: "Timber", number: 12, team: "away", teamName: "Arsenal", position: "LB", zone_label: "Left Flank Defensive Third", xPercent: 78, yPercent: 82, heat_weight: 0.88, form_score: 79, stats: "Tackles: 3/4 | Seam Gap: 14m" },
  { id: "a3", name: "Gabriel", number: 6, team: "away", teamName: "Arsenal", position: "CB", zone_label: "Left Center-Back Zone", xPercent: 81, yPercent: 62, heat_weight: 0.9, form_score: 82, stats: "Clearances: 7 | Blocks: 3" },
  { id: "a4", name: "Saliba", number: 2, team: "away", teamName: "Arsenal", position: "CB", zone_label: "Right Center-Back Zone", xPercent: 81, yPercent: 38, heat_weight: 0.92, form_score: 84, stats: "Duels: 5/5 | Aer: 4/4" },
  { id: "a5", name: "White", number: 4, team: "away", teamName: "Arsenal", position: "RB", zone_label: "Right Flank Defensive Third", xPercent: 78, yPercent: 18, heat_weight: 0.86, form_score: 80, stats: "Recoveries: 5 | Passes: 48" },
  { id: "a6", name: "Partey", number: 5, team: "away", teamName: "Arsenal", position: "DM", zone_label: "Deep Pivot & Central Corridor", xPercent: 67, yPercent: 55, heat_weight: 0.95, form_score: 80, stats: "Pass Acc: 89% | Duels: 6" },
  { id: "a7", name: "Rice", number: 41, team: "away", teamName: "Arsenal", position: "CM", zone_label: "Right Central Half-Space", xPercent: 64, yPercent: 35, heat_weight: 1.1, form_score: 85, stats: "Prog Runs: 4 | Tackles: 4" },
  { id: "a8", name: "Ødegaard", number: 8, team: "away", teamName: "Arsenal", position: "AM", zone_label: "Zone 14 / Attacking Pocket", xPercent: 55.5, yPercent: 52, heat_weight: 1.25, form_score: 88, stats: "xG+xA: 0.65 | Key Passes: 5" },
  { id: "a9", name: "Martinelli", number: 11, team: "away", teamName: "Arsenal", position: "LW", zone_label: "Left Wing & Final Third", xPercent: 53.5, yPercent: 84, heat_weight: 1.1, form_score: 83, stats: "Goals: 1 | Fast Breaks: 3" },
  { id: "a10", name: "Havertz", number: 29, team: "away", teamName: "Arsenal", position: "ST", zone_label: "Penalty Box & Central Spearhead", xPercent: 51.5, yPercent: 50, heat_weight: 1.2, form_score: 86, stats: "Aerial Duels: 6/9 | Woodwork: 1" },
  { id: "a11", name: "Saka", number: 7, team: "away", teamName: "Arsenal", position: "RW", zone_label: "Right Half-Space & Byline", xPercent: 53.5, yPercent: 16, heat_weight: 1.38, form_score: 91, stats: "Goals: 1 | Box Touches: 8" },
];

interface PitchCanvasProps {
  homeTeamName?: string;
  awayTeamName?: string;
  homeScore?: number;
  awayScore?: number;
  matchMinute?: string;
  homeLineup?: PitchLineupSlot[];
  awayLineup?: PitchLineupSlot[];
  homePossession?: number;
  homeShots?: number;
  awayShots?: number;
  homeForm?: number;
  awayForm?: number;
  homeWinProb?: number;
  awayWinProb?: number;
  activeTool?: "vector" | "zone" | "press" | "erase";
  pinsLocked?: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function teamAbbrev(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length >= 2) return words.map((w) => w[0]).join("").slice(0, 3).toUpperCase();
  return name.slice(0, 3).toUpperCase();
}

export default function PitchCanvas({
  homeTeamName = "Chelsea",
  awayTeamName = "Arsenal",
  homeScore = 2,
  awayScore = 2,
  matchMinute = "74'",
  homeLineup,
  awayLineup,
  homePossession = 52,
  homeShots = 14,
  awayShots = 10,
  homeForm = 9,
  awayForm = 8,
  homeWinProb = 45,
  awayWinProb = 28,
  activeTool,
  pinsLocked = false,
}: PitchCanvasProps) {
  const [showChannels, setShowChannels] = useState(true);
  const [showPassLines, setShowPassLines] = useState(true);
  const [showHeatZones, setShowHeatZones] = useState(true);
  const [heatFilter, setHeatFilter] = useState<"combined" | "home" | "away">("combined");
  const [simPhase, setSimPhase] = useState<"balanced" | "home_siege" | "away_counter">("balanced");
  const [isPlaying, setIsPlaying] = useState(false);
  const [pulseTick, setPulseTick] = useState(0);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | number | null>(null);

  useEffect(() => {
    if (!activeTool) return;
    if (activeTool === "vector") {
      setShowPassLines(true);
      setShowChannels(true);
    } else if (activeTool === "zone") {
      setShowChannels(true);
      setShowHeatZones(true);
    } else if (activeTool === "press") {
      setShowHeatZones(true);
      setShowPassLines(false);
    } else if (activeTool === "erase") {
      setShowPassLines(false);
      setShowHeatZones(false);
    }
  }, [activeTool]);

  useEffect(() => {
    setSelectedPlayerId(null);
  }, [homeTeamName, awayTeamName]);

  useEffect(() => {
    if (!isPlaying) return;
    const id = setInterval(() => {
      setPulseTick((t) => (t + 1) % 3);
    }, 1400);
    return () => clearInterval(id);
  }, [isPlaying]);

  const effectivePhase = useMemo(() => {
    if (!isPlaying) return simPhase;
    const cycle: Array<"balanced" | "home_siege" | "away_counter"> = ["balanced", "home_siege", "away_counter"];
    return cycle[pulseTick % 3];
  }, [isPlaying, pulseTick, simPhase]);

  const simulatedPlayers: PitchPlayer[] = useMemo(() => {
    const rawHome: PitchPlayer[] =
      homeLineup && homeLineup.length > 0
        ? homeLineup.map((s) => ({
            id: `h-${s.id}-${s.position}`,
            name: s.name.split(" ").slice(-1)[0] || s.name,
            number: s.number,
            team: "home",
            teamName: homeTeamName,
            position: s.position,
            zone_label: s.zone_label,
            xPercent: s.base_x,
            yPercent: s.base_y,
            heat_weight: s.heat_weight,
            form_score: s.form_score,
            stats: s.stats,
          }))
        : DEFAULT_HOME_PLAYERS.map((p) => ({ ...p, teamName: homeTeamName }));

    const rawAway: PitchPlayer[] =
      awayLineup && awayLineup.length > 0
        ? awayLineup.map((s) => ({
            id: `a-${s.id}-${s.position}`,
            name: s.name.split(" ").slice(-1)[0] || s.name,
            number: s.number,
            team: "away",
            teamName: awayTeamName,
            position: s.position,
            zone_label: s.zone_label,
            xPercent: s.base_x,
            yPercent: s.base_y,
            heat_weight: s.heat_weight,
            form_score: s.form_score,
            stats: s.stats,
          }))
        : DEFAULT_AWAY_PLAYERS.map((p) => ({ ...p, teamName: awayTeamName }));

    // Calculate dynamic pitch push from predicted possession, shots, form & phase
    const possFactor = (homePossession - 50.0) / 25.0; // -1..+1
    const shotFactor = clamp((homeShots - awayShots) / 18.0, -0.7, 0.7);
    const formFactor = clamp((homeForm - awayForm) / 15.0, -0.5, 0.5);
    const phaseShift =
      effectivePhase === "home_siege" ? 11.5 : effectivePhase === "away_counter" ? -11.5 : 0.0;

    // Positive shift pushes BOTH teams toward Away's goal (x -> 100%)
    const globalPush = possFactor * 11.0 + shotFactor * 5.0 + formFactor * 3.0 + phaseShift;

    const shiftPlayer = (p: PitchPlayer): PitchPlayer => {
      if (p.position === "GK") return p;
      const isAtt = ["ST", "LW", "RW", "AM"].includes(p.position);
      const isMid = ["CM", "DM"].includes(p.position);
      const roleMult = isAtt ? 1.25 : isMid ? 1.05 : 0.78;
      // Add subtle lateral half-space drift during attacking waves
      const wingPull =
        ["LW", "RW"].includes(p.position) && effectivePhase !== "balanced"
          ? p.yPercent < 50
            ? 2.2
            : -2.2
          : 0.0;

      const xMin = p.team === "home" ? 13 : 17;
      const xMax = p.team === "home" ? 86 : 87;
      const shiftedX = clamp(p.xPercent + globalPush * roleMult, xMin, xMax);
      const shiftedY = clamp(p.yPercent + wingPull, 10, 90);

      // Dynamic heat multiplier responds to team shots & form
      const teamScale =
        p.team === "home"
          ? (0.85 + (homePossession / 100) * 0.4 + homeShots / 45)
          : (0.85 + ((100 - homePossession) / 100) * 0.4 + awayShots / 45);

      return {
        ...p,
        xPercent: round1(shiftedX),
        yPercent: round1(shiftedY),
        heat_weight: round2(clamp(p.heat_weight * teamScale, 0.45, 2.2)),
      };
    };

    return [...rawHome.map(shiftPlayer), ...rawAway.map(shiftPlayer)];
  }, [homeLineup, awayLineup, homeTeamName, awayTeamName, homePossession, homeShots, awayShots, homeForm, awayForm, effectivePhase]);

  const selectedPlayer = useMemo(
    () => simulatedPlayers.find((p) => p.id === selectedPlayerId) || null,
    [simulatedPlayers, selectedPlayerId]
  );

  // Build 18 x 11 predicted ground heatmap density grid
  const heatCells = useMemo(() => {
    const cols = 18;
    const rows = 11;
    const cells: {
      gx: number;
      gy: number;
      x: number;
      y: number;
      w: number;
      h: number;
      homeHeat: number;
      awayHeat: number;
      spotHeat: number;
    }[] = [];

    const w = 1000 / cols;
    const h = 630 / rows;

    const activePlayers = selectedPlayer
      ? [selectedPlayer]
      : simulatedPlayers.filter((p) =>
          heatFilter === "home" ? p.team === "home" : heatFilter === "away" ? p.team === "away" : true
        );

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cxPct = ((c + 0.5) / cols) * 100;
        const cyPct = ((r + 0.5) / rows) * 100;
        let homeHeat = 0;
        let awayHeat = 0;
        let spotHeat = 0;

        for (const p of activePlayers) {
          const isWinger = ["LW", "RW", "LB", "RB"].includes(p.position);
          const isStriker = ["ST", "AM"].includes(p.position);
          // Players stretch forward along the flank or into the opposing box where they play most
          const targetBiasX = p.team === "home" ? (isStriker ? 4.5 : isWinger ? 3.5 : 1.5) : (isStriker ? -4.5 : isWinger ? -3.5 : -1.5);
          const px = p.xPercent + targetBiasX;
          const py = p.yPercent;

          const sigmaX = isWinger ? 13.5 : isStriker ? 11.0 : 10.0;
          const sigmaY = isWinger ? 9.5 : 12.5;
          const dx = (cxPct - px) / sigmaX;
          const dy = (cyPct - py) / sigmaY;
          const contrib = Math.exp(-0.5 * (dx * dx + dy * dy)) * p.heat_weight;

          if (selectedPlayer) {
            spotHeat += contrib * 1.45;
          } else if (p.team === "home") {
            homeHeat += contrib;
          } else {
            awayHeat += contrib;
          }
        }

        cells.push({
          gx: c,
          gy: r,
          x: 25 + c * w,
          y: 25 + r * h,
          w: w + 0.6,
          h: h + 0.6,
          homeHeat,
          awayHeat,
          spotHeat,
        });
      }
    }
    return cells;
  }, [simulatedPlayers, selectedPlayer, heatFilter]);

  // Dynamic Passing Vectors between each team's live DM/CM -> AM -> ST/RW
  const dynamicVectors = useMemo(() => {
    const getPos = (team: "home" | "away", roles: string[]) => {
      for (const r of roles) {
        const found = simulatedPlayers.find((p) => p.team === team && p.position === r);
        if (found) return found;
      }
      return simulatedPlayers.find((p) => p.team === team);
    };

    const toSvg = (p?: PitchPlayer) =>
      p ? { x: 25 + (p.xPercent / 100) * 1000, y: 25 + (p.yPercent / 100) * 630 } : null;

    const hDm = toSvg(getPos("home", ["DM", "CM"]));
    const hAm = toSvg(getPos("home", ["AM", "CM"]));
    const hSt = toSvg(getPos("home", ["ST", "RW"]));
    const hRw = toSvg(getPos("home", ["RW", "LW"]));

    const aDm = toSvg(getPos("away", ["DM", "CM"]));
    const aAm = toSvg(getPos("away", ["AM", "CM"]));
    const aSt = toSvg(getPos("away", ["ST", "RW"]));
    const aLw = toSvg(getPos("away", ["LW", "RW"]));

    return {
      home: [
        hDm && hAm ? { from: hDm, to: hAm } : null,
        hAm && hSt ? { from: hAm, to: hSt } : null,
        hAm && hRw ? { from: hAm, to: hRw } : null,
      ].filter(Boolean) as { from: { x: number; y: number }; to: { x: number; y: number } }[],
      away: [
        aDm && aAm ? { from: aDm, to: aAm } : null,
        aAm && aSt ? { from: aAm, to: aSt } : null,
        aAm && aLw ? { from: aAm, to: aLw } : null,
      ].filter(Boolean) as { from: { x: number; y: number }; to: { x: number; y: number } }[],
    };
  }, [simulatedPlayers]);

  // Real Block Compactness & Territorial Tilt
  const homeOutfield = simulatedPlayers.filter((p) => p.team === "home" && p.position !== "GK");
  const awayOutfield = simulatedPlayers.filter((p) => p.team === "away" && p.position !== "GK");
  const homeCompM = homeOutfield.length
    ? ((Math.max(...homeOutfield.map((p) => p.xPercent)) - Math.min(...homeOutfield.map((p) => p.xPercent))) * 1.05).toFixed(1)
    : "33.5";
  const awayCompM = awayOutfield.length
    ? ((Math.max(...awayOutfield.map((p) => p.xPercent)) - Math.min(...awayOutfield.map((p) => p.xPercent))) * 1.05).toFixed(1)
    : "35.0";

  const homeAbbr = teamAbbrev(homeTeamName);
  const awayAbbr = teamAbbrev(awayTeamName);

  return (
    <div className="product-card bg-white border border-cohere-hairline rounded-lg shadow-sm p-6 space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between pb-4 border-b border-cohere-hairline gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-cohere-coral animate-pulse" />
            <span className="font-mono text-xs font-bold text-cohere-coral uppercase tracking-wider">
              {matchMinute} SIM
            </span>
          </div>
          <div className="flex items-center gap-2.5 font-display font-bold text-base sm:text-lg text-cohere-primary">
            <span>{homeTeamName}</span>
            <span className="px-2 py-0.5 rounded bg-cohere-soft-stone font-mono text-sm">
              {homeScore} : {awayScore}
            </span>
            <span>{awayTeamName}</span>
          </div>
          <span className="text-[11px] font-mono text-cohere-slate bg-cohere-soft-stone px-2 py-0.5 rounded border border-cohere-hairline">
            Territory Tilt: {homePossession}% / {100 - homePossession}% • Win Share: {homeWinProb}% vs {awayWinProb}%
          </span>
        </div>

        {/* Toggles */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsPlaying(!isPlaying)}
            className={`px-2.5 py-1 rounded-full text-xs font-mono font-bold border flex items-center gap-1 transition-colors ${
              isPlaying
                ? "bg-cohere-coral text-white border-cohere-coral"
                : "bg-cohere-soft-stone text-cohere-primary border-cohere-hairline hover:bg-white"
            }`}
          >
            {isPlaying ? <Pause size={11} /> : <Play size={11} />}
            <span>{isPlaying ? "Pause Sim" : "Animate Sim"}</span>
          </button>

          {(
            [
              { id: "balanced", label: "Balanced" },
              { id: "home_siege", label: `${homeAbbr} Siege` },
              { id: "away_counter", label: `${awayAbbr} Press` },
            ] as const
          ).map((ph) => (
            <button
              key={ph.id}
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setSimPhase(ph.id);
              }}
              className={`px-2.5 py-1 rounded-full text-xs font-mono border transition-colors ${
                effectivePhase === ph.id
                  ? "bg-cohere-primary text-white border-cohere-primary font-bold"
                  : "bg-white text-cohere-slate border-cohere-hairline hover:bg-cohere-soft-stone"
              }`}
            >
              {ph.label}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setShowPassLines(!showPassLines)}
            className={`px-2.5 py-1 rounded-full text-xs font-mono font-medium border transition-colors ${
              showPassLines
                ? "bg-cohere-primary text-white border-cohere-primary"
                : "bg-white text-cohere-slate border-cohere-hairline hover:bg-cohere-soft-stone"
            }`}
          >
            Vectors
          </button>
          <button
            type="button"
            onClick={() => setShowHeatZones(!showHeatZones)}
            className={`px-2.5 py-1 rounded-full text-xs font-mono font-medium border transition-colors ${
              showHeatZones
                ? "bg-cohere-coral text-white border-cohere-coral"
                : "bg-white text-cohere-slate border-cohere-hairline hover:bg-cohere-soft-stone"
            }`}
          >
            Predicted Heatmap
          </button>
        </div>
      </div>

      {/* Heatmap Layer Selector Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-cohere-muted flex items-center gap-1 mr-1">
            <Flame size={13} className="text-cohere-coral" />
            Ground Heatmap Layer:
          </span>
          {[
            { id: "combined", label: "Combined Match Heat" },
            { id: "home", label: `${homeTeamName} Zones` },
            { id: "away", label: `${awayTeamName} Zones` },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setSelectedPlayerId(null);
                setShowHeatZones(true);
                setHeatFilter(opt.id as any);
              }}
              className={`px-2.5 py-1 rounded text-[11px] border transition-colors ${
                !selectedPlayer && heatFilter === opt.id
                  ? "bg-cohere-soft-stone border-cohere-primary font-bold text-cohere-primary"
                  : "bg-white border-cohere-hairline text-cohere-slate hover:bg-cohere-soft-stone/50"
              }`}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowChannels(!showChannels)}
            className="px-2.5 py-1 rounded text-[11px] border bg-white border-cohere-hairline text-cohere-slate hover:bg-cohere-soft-stone/50"
          >
            {showChannels ? "Hide Channels" : "Show 5 Channels"}
          </button>
        </div>

        <div className="text-[11px] text-cohere-slate flex items-center gap-1.5">
          <Crosshair size={12} className="text-cohere-coral" />
          <span>
            {selectedPlayer
              ? `Spotlight: ${selectedPlayer.name} (${selectedPlayer.zone_label})`
              : "Click any player pin to inspect their individual pitch heatmap zone"}
          </span>
        </div>
      </div>

      {/* Main Pitch Wrapper */}
      <div className="relative w-full aspect-[1050/680] bg-[#f7f6f2] rounded-lg border border-cohere-hairline overflow-hidden select-none">
        {/* SVG Regulation Pitch Lines + Dynamic Simulated Heatmap Grid */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          preserveAspectRatio="none"
          viewBox="0 0 1050 680"
        >
          <defs>
            <marker
              id="arrow-home"
              markerHeight="6"
              markerWidth="6"
              orient="auto-start-reverse"
              refX="6"
              refY="5"
              viewBox="0 0 10 10"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#003c33" />
            </marker>
            <marker
              id="arrow-away"
              markerHeight="6"
              markerWidth="6"
              orient="auto-start-reverse"
              refX="6"
              refY="5"
              viewBox="0 0 10 10"
            >
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#ff7759" />
            </marker>
            <filter id="heatBlur" x="-15%" y="-15%" width="130%" height="130%">
              <feGaussianBlur stdDeviation="18" />
            </filter>
          </defs>

          {/* Simulated Dynamic Player-Zone Heatmap Grid */}
          {showHeatZones && (
            <g filter="url(#heatBlur)">
              {heatCells.map((cell) => {
                if (selectedPlayer) {
                  const op = clamp(cell.spotHeat * 0.42, 0, 0.72);
                  if (op < 0.04) return null;
                  const fill = selectedPlayer.team === "home" ? "#00695c" : "#ff5722";
                  return (
                    <rect
                      key={`${cell.gx}-${cell.gy}`}
                      x={cell.x}
                      y={cell.y}
                      width={cell.w}
                      height={cell.h}
                      fill={fill}
                      fillOpacity={op}
                    />
                  );
                }

                const hOp = heatFilter === "away" ? 0 : clamp((cell.homeHeat - 0.35) * 0.28, 0, 0.56);
                const aOp = heatFilter === "home" ? 0 : clamp((cell.awayHeat - 0.35) * 0.28, 0, 0.56);
                if (hOp < 0.03 && aOp < 0.03) return null;
                const dominantHome = hOp >= aOp;
                return (
                  <rect
                    key={`${cell.gx}-${cell.gy}`}
                    x={cell.x}
                    y={cell.y}
                    width={cell.w}
                    height={cell.h}
                    fill={dominantHome ? "#005b4f" : "#ff7043"}
                    fillOpacity={Math.max(hOp, aOp)}
                  />
                );
              })}
            </g>
          )}

          {/* Regulation Pitch Markings */}
          <g fill="none" stroke="#cfcfd6" strokeWidth="2">
            <rect height="630" width="1000" x="25" y="25" />
            <line x1="525" x2="525" y1="25" y2="655" />
            <circle cx="525" cy="340" r="91.5" />
            <circle cx="525" cy="340" fill="#cfcfd6" r="2.5" />

            {/* Left Penalty Area */}
            <rect height="390" width="165" x="25" y="145" />
            <rect height="190" width="55" x="25" y="245" />
            <circle cx="135" cy="340" fill="#cfcfd6" r="2.5" />
            <path d="M 190 270 A 91.5 91.5 0 0 1 190 410" />

            {/* Right Penalty Area */}
            <rect height="390" width="165" x="860" y="145" />
            <rect height="190" width="55" x="970" y="245" />
            <circle cx="915" cy="340" fill="#cfcfd6" r="2.5" />
            <path d="M 860 270 A 91.5 91.5 0 0 0 860 410" />
          </g>

          {/* Dynamic Passing & Progression Vectors */}
          {showPassLines && (
            <g opacity="0.72">
              {(!selectedPlayer || selectedPlayer.team === "home") &&
                dynamicVectors.home.map((v, idx) => (
                  <line
                    key={`hv-${idx}`}
                    x1={v.from.x}
                    y1={v.from.y}
                    x2={v.to.x}
                    y2={v.to.y}
                    stroke="#003c33"
                    strokeWidth="2.5"
                    strokeDasharray="6 4"
                    markerEnd="url(#arrow-home)"
                  />
                ))}
              {(!selectedPlayer || selectedPlayer.team === "away") &&
                dynamicVectors.away.map((v, idx) => (
                  <line
                    key={`av-${idx}`}
                    x1={v.from.x}
                    y1={v.from.y}
                    x2={v.to.x}
                    y2={v.to.y}
                    stroke="#ff7759"
                    strokeWidth="2.5"
                    strokeDasharray="6 4"
                    markerEnd="url(#arrow-away)"
                  />
                ))}
            </g>
          )}
        </svg>

        {/* 5 Channels Overlay */}
        {showChannels && (
          <div className="absolute inset-0 grid grid-cols-5 pointer-events-none opacity-45">
            <div className="border-r border-dashed border-[#75758a] h-full flex items-start justify-center pt-2">
              <span className="font-mono text-[9px] uppercase tracking-wider text-cohere-slate">
                {homeAbbr} Def / {awayAbbr} Att
              </span>
            </div>
            <div className="border-r border-dashed border-[#75758a] h-full flex items-start justify-center pt-2">
              <span className="font-mono text-[9px] uppercase tracking-wider text-cohere-slate">
                Left Half-Space
              </span>
            </div>
            <div className="border-r border-dashed border-[#75758a] h-full flex items-start justify-center pt-2">
              <span className="font-mono text-[9px] uppercase tracking-wider text-cohere-slate">
                Central Engine
              </span>
            </div>
            <div className="border-r border-dashed border-[#75758a] h-full flex items-start justify-center pt-2">
              <span className="font-mono text-[9px] uppercase tracking-wider text-cohere-slate">
                Right Half-Space
              </span>
            </div>
            <div className="h-full flex items-start justify-center pt-2">
              <span className="font-mono text-[9px] uppercase tracking-wider text-cohere-slate">
                {homeAbbr} Att / {awayAbbr} Box
              </span>
            </div>
          </div>
        )}

        {/* Interactive Player Pins Layer */}
        <div className="absolute inset-0 pointer-events-auto">
          {simulatedPlayers.map((player) => {
            const isHome = player.team === "home";
            const isSelected = selectedPlayer?.id === player.id;
            const dimmed = selectedPlayer && !isSelected && selectedPlayer.team !== player.team;

            return (
              <div
                key={player.id}
                onClick={() =>
                  !pinsLocked &&
                  setSelectedPlayerId((prev) => (prev === player.id ? null : player.id))
                }
                style={{
                  left: `${player.xPercent}%`,
                  top: `${player.yPercent}%`,
                }}
                className={`group absolute -translate-x-1/2 -translate-y-1/2 z-10 transition-all duration-500 ${
                  pinsLocked ? "cursor-not-allowed" : "cursor-pointer hover:scale-125"
                } ${dimmed ? "opacity-45" : "opacity-100"}`}
              >
                {/* Circle Pin */}
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center font-mono text-[11px] font-bold shadow-md border-2 ${
                    isHome
                      ? "bg-cohere-deep-green text-white border-white"
                      : "bg-cohere-coral text-white border-white"
                  } ${isSelected ? "ring-2 ring-cohere-primary scale-125" : ""}`}
                >
                  {player.number}
                </div>

                {/* Name Label */}
                <span className="absolute -bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[9px] font-bold text-cohere-primary bg-white/95 px-1 rounded shadow-xs border border-cohere-hairline">
                  {player.name}
                </span>

                {/* Hover Tooltip */}
                <div className="opacity-0 group-hover:opacity-100 pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap bg-cohere-primary text-white text-[10px] font-mono p-2 rounded shadow-lg transition-opacity z-30">
                  <div className="font-bold">
                    {player.teamName} #{player.number} {player.name} ({player.position})
                  </div>
                  <div className="text-cohere-coral">Zone: {player.zone_label}</div>
                  <div className="text-cohere-hairline">{player.stats}</div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Dynamic Block Compactness Indicators */}
        <div className="absolute left-[4%] bottom-2 bg-white/90 px-2.5 py-0.5 rounded border border-cohere-hairline font-mono text-[10px] font-semibold text-cohere-deep-green shadow-xs">
          {homeAbbr} Block: {homeCompM}m • {homeShots} Shots
        </div>
        <div className="absolute right-[4%] bottom-2 bg-white/90 px-2.5 py-0.5 rounded border border-cohere-hairline font-mono text-[10px] font-semibold text-cohere-coral shadow-xs">
          {awayAbbr} Block: {awayCompM}m • {awayShots} Shots
        </div>
      </div>

      {/* Selected Player Zone Heatmap Spotlight Card */}
      {selectedPlayer && (
        <div className="p-4 rounded bg-cohere-soft-stone border border-cohere-hairline flex flex-wrap items-center justify-between gap-3 animate-fade-in">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center text-white font-mono font-bold ${
                selectedPlayer.team === "home" ? "bg-cohere-deep-green" : "bg-cohere-coral"
              }`}
            >
              #{selectedPlayer.number}
            </div>
            <div>
              <div className="font-display font-bold text-base text-cohere-primary">
                {selectedPlayer.name} ({selectedPlayer.position}) — {selectedPlayer.zone_label}
              </div>
              <div className="text-xs font-mono text-cohere-slate">
                {selectedPlayer.teamName} • Pitch Coords ({selectedPlayer.xPercent}% X, {selectedPlayer.yPercent}% Y) •{" "}
                {selectedPlayer.stats}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href={`/player/${encodeURIComponent(
                selectedPlayer.name
                  .toLowerCase()
                  .normalize("NFD")
                  .replace(/[\u0300-\u036f]/g, "")
                  .replace(/\s+/g, "-")
              )}`}
              className="text-xs font-mono text-white bg-cohere-coral hover:bg-cohere-coral/90 px-2.5 py-1 rounded font-bold"
            >
              Open Dossier →
            </Link>
            <button
              type="button"
              onClick={() => setSelectedPlayerId(null)}
              className="text-xs font-mono text-cohere-slate hover:text-cohere-primary px-2 py-1 rounded bg-white border border-cohere-hairline"
            >
              Show Full Team Heat
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
