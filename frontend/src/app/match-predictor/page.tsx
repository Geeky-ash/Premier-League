"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  predictMatchOutcome,
  fetchClubs,
  fetchLiveClubForm,
  fetchLiveMatchPreview,
  MatchPredictResponse,
  LiveClubFormResponse,
  MatchPreviewResponse,
} from "@/lib/api";
import { getClubCrest } from "@/lib/logos";
import { motion } from "framer-motion";
import PitchCanvas from "@/components/PitchCanvas";
import OutcomeSignalCard from "@/components/OutcomeSignalCard";
import {
  ShieldAlert,
  Flame,
  BarChart2,
  CheckCircle,
  CheckCircle2,
  Play,
  RotateCcw,
  Sparkles,
  Swords,
  TrendingUp,
} from "lucide-react";

const FEATURED_DERBIES = [
  { name: "North London Derby", home: "Arsenal", away: "Tottenham Hotspur" },
  { name: "Manchester Derby", home: "Manchester City", away: "Manchester United" },
  { name: "Title Showdown", home: "Manchester City", away: "Liverpool" },
  { name: "London Rivalry", home: "Arsenal", away: "Chelsea" },
  { name: "North West Classic", home: "Liverpool", away: "Manchester United" },
];

const REFEREE_OPTIONS = [
  { name: "Anthony Taylor", yellows: 4.62, strictness: 6.5 },
  { name: "Michael Oliver", yellows: 4.10, strictness: 5.8 },
  { name: "Paul Tierney", yellows: 3.85, strictness: 4.8 },
  { name: "Simon Hooper", yellows: 4.40, strictness: 6.2 },
  { name: "Jarred Gillett", yellows: 4.76, strictness: 7.2 },
  { name: "Andy Madley", yellows: 3.75, strictness: 4.2 },
];

export default function MatchPredictorPage() {
  const [clubs, setClubs] = useState<string[]>([
    "Arsenal",
    "Aston Villa",
    "Bournemouth",
    "Brentford",
    "Brighton & Hove Albion",
    "Chelsea",
    "Crystal Palace",
    "Everton",
    "Fulham",
    "Ipswich Town",
    "Leicester City",
    "Liverpool",
    "Manchester City",
    "Manchester United",
    "Newcastle United",
    "Nottingham Forest",
    "Southampton",
    "Tottenham Hotspur",
    "West Ham United",
    "Wolverhampton Wanderers",
  ]);
  const [homeTeam, setHomeTeam] = useState("Arsenal");
  const [awayTeam, setAwayTeam] = useState("Chelsea");
  const [selectedReferee, setSelectedReferee] = useState(REFEREE_OPTIONS[0]);
  const [predictionMode, setPredictionMode] = useState<"pre_match" | "in_play">("pre_match");
  const [matchMinute, setMatchMinute] = useState(65);
  const [homePossession, setHomePossession] = useState(56);
  const [homeShots, setHomeShots] = useState(15);
  const [awayShots, setAwayShots] = useState(10);
  const [homeGoals, setHomeGoals] = useState(0);
  const [awayGoals, setAwayGoals] = useState(0);
  const [homeForm, setHomeForm] = useState(12);
  const [awayForm, setAwayForm] = useState(7);
  const [prediction, setPrediction] = useState<MatchPredictResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [clubFormInfo, setClubFormInfo] = useState<LiveClubFormResponse | null>(null);
  const [previewIntel, setPreviewIntel] = useState<MatchPreviewResponse | null>(null);
  const [syncingForm, setSyncingForm] = useState(false);

  const syncLiveForm = async (
    hTeam = homeTeam,
    aTeam = awayTeam,
    applyTacticalBaselines = true
  ) => {
    setSyncingForm(true);
    try {
      const [formRes, previewRes] = await Promise.all([
        fetchLiveClubForm(hTeam, aTeam),
        fetchLiveMatchPreview(hTeam, aTeam).catch(() => null),
      ]);
      setClubFormInfo(formRes);
      if (previewRes) setPreviewIntel(previewRes);
      if (applyTacticalBaselines) {
        if (formRes.recommended) {
          setHomePossession(formRes.recommended.home_possession);
          setHomeShots(formRes.recommended.home_shots);
          setAwayShots(formRes.recommended.away_shots);
          setHomeForm(formRes.recommended.home_form_points);
          setAwayForm(formRes.recommended.away_form_points);
        } else {
          if (formRes.home) setHomeForm(formRes.home.last5_points);
          if (formRes.away) setAwayForm(formRes.away.last5_points);
        }
      }
    } catch {
    } finally {
      setSyncingForm(false);
    }
  };

  useEffect(() => {
    fetchClubs()
      .then((list) => {
        if (list && list.length > 0) setClubs(list);
      })
      .catch(() => {});
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const h = params.get("home");
      const a = params.get("away");
      if (h) setHomeTeam(h);
      if (a) setAwayTeam(a);
    }
  }, []);

  useEffect(() => {
    syncLiveForm(homeTeam, awayTeam, true);
  }, [homeTeam, awayTeam]);

  const triggerPredict = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await predictMatchOutcome({
        home_team: homeTeam,
        away_team: awayTeam,
        home_possession: homePossession,
        home_shots: homeShots,
        away_shots: awayShots,
        home_goals: predictionMode === "in_play" ? homeGoals : 0,
        away_goals: predictionMode === "in_play" ? awayGoals : 0,
        home_form_points: homeForm,
        away_form_points: awayForm,
        prediction_mode: predictionMode,
        match_minute: matchMinute,
        referee_name: selectedReferee.name,
        referee_yellows_per_game: selectedReferee.yellows,
        referee_strictness_index: selectedReferee.strictness,
      });
      setPrediction(res);
    } catch (err: any) {
      setErrorMsg(err?.message || "Unable to reach Match Prediction engine.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(triggerPredict, 120);
    return () => clearTimeout(t);
  }, [
    homeTeam,
    awayTeam,
    selectedReferee,
    predictionMode,
    matchMinute,
    homePossession,
    homeShots,
    awayShots,
    homeGoals,
    awayGoals,
    homeForm,
    awayForm,
  ]);

  const loadDerby = (home: string, away: string) => {
    setHomeTeam(home);
    setAwayTeam(away);
  };

  const pHome = prediction?.probabilities["Home Win"] ?? 45;
  const pDraw = prediction?.probabilities["Draw"] ?? 27;
  const pAway = prediction?.probabilities["Away Win"] ?? 28;
  const outcomeTitle =
    prediction?.predicted_outcome === "Home Win"
      ? `${homeTeam} Win`
      : prediction?.predicted_outcome === "Away Win"
      ? `${awayTeam} Win`
      : prediction?.predicted_outcome || "Simulating...";

  return (
    <div className="space-y-8 animate-fade-in font-body text-cohere-ink">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2 text-xs font-mono font-bold uppercase tracking-wider text-cohere-coral">
          <ShieldAlert className="w-4 h-4" /> Module 02 // Gradient-Boosted Classification
        </div>
        <h2 className="text-3xl font-display font-medium text-cohere-primary tracking-tight mt-1">
          Match Outcome Predictor
        </h2>
        <p className="text-sm text-cohere-body-muted mt-1 max-w-2xl">
          Predict 3-way matchday outcomes with a logistic-regression + XGBoost ensemble trained on real Premier League results since 2019/20, evaluated on held-out seasons against bookmaker closing odds.
        </p>
      </div>

      {/* Featured Derbies Quick Bar */}
      <div className="product-card p-5">
        <div className="text-xs font-bold text-cohere-slate uppercase tracking-wider mb-3 flex items-center justify-between font-mono">
          <span className="flex items-center gap-1.5">
            <Swords size={14} className="text-cohere-coral" />
            Featured Premier League Matchups
          </span>
          <span className="text-[11px] text-cohere-coral font-medium">Click to simulate fixture</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {FEATURED_DERBIES.map((d) => {
            const isMatch = homeTeam === d.home && awayTeam === d.away;
            return (
              <button
                key={d.name}
                type="button"
                onClick={() => loadDerby(d.home, d.away)}
                className={`p-3 rounded-lg text-left border transition-all flex flex-col justify-between ${
                  isMatch
                    ? "bg-white border-cohere-coral shadow-sm text-cohere-primary font-bold"
                    : "bg-white/80 border-cohere-hairline hover:border-cohere-primary/30 text-cohere-ink"
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-2">
                  <Image
                    src={getClubCrest(d.home)}
                    alt={d.home}
                    width={22}
                    height={22}
                    unoptimized
                  />
                  <span className="text-[10px] font-mono font-bold text-cohere-coral">VS</span>
                  <Image
                    src={getClubCrest(d.away)}
                    alt={d.away}
                    width={22}
                    height={22}
                    unoptimized
                  />
                </div>
                <div className="text-xs font-bold truncate">{d.name}</div>
                <div className="text-[10px] text-cohere-muted truncate">
                  {d.home.split(" ")[0]} v {d.away.split(" ")[0]}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Fixture Matchup Banner */}
      <div className="product-card p-6 relative overflow-hidden">
        <div className="grid grid-cols-1 md:grid-cols-11 gap-6 items-center">
          {/* Home Team */}
          <div className="md:col-span-5 flex flex-col sm:flex-row items-center gap-4 bg-white p-4 rounded-lg border border-cohere-hairline">
            <div className="relative w-16 h-16 shrink-0 flex items-center justify-center p-2 rounded-sm bg-cohere-soft-stone border border-cohere-hairline">
              <Image
                src={getClubCrest(homeTeam)}
                alt={homeTeam}
                width={52}
                height={52}
                className="w-full h-full object-contain"
                unoptimized
              />
            </div>
            <div className="flex-1 w-full space-y-1 text-center sm:text-left">
              <label className="text-xs font-mono font-bold text-cohere-coral uppercase tracking-wider block">
                Home Club
              </label>
              <select
                value={homeTeam}
                onChange={(e) => setHomeTeam(e.target.value)}
                className="cohere-input text-base font-bold w-full cursor-pointer bg-white text-cohere-ink border border-cohere-hairline rounded-sm px-3 py-2"
              >
                {Array.from(new Set([homeTeam, ...clubs])).map((c) => (
                  <option key={c} value={c} disabled={c === awayTeam}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* VS Divider */}
          <div className="md:col-span-1 text-center flex flex-col items-center justify-center">
            <div className="w-10 h-10 rounded-full bg-white border border-cohere-coral flex items-center justify-center text-xs font-mono font-black text-cohere-coral shadow-sm">
              VS
            </div>
          </div>

          {/* Away Team */}
          <div className="md:col-span-5 flex flex-col sm:flex-row-reverse items-center gap-4 bg-white p-4 rounded-lg border border-cohere-hairline">
            <div className="relative w-16 h-16 shrink-0 flex items-center justify-center p-2 rounded-sm bg-cohere-soft-stone border border-cohere-hairline">
              <Image
                src={getClubCrest(awayTeam)}
                alt={awayTeam}
                width={52}
                height={52}
                className="w-full h-full object-contain"
                unoptimized
              />
            </div>
            <div className="flex-1 w-full space-y-1 text-center sm:text-right">
              <label className="text-xs font-mono font-bold text-cohere-action-blue uppercase tracking-wider block">
                Away Club
              </label>
              <select
                value={awayTeam}
                onChange={(e) => setAwayTeam(e.target.value)}
                className="cohere-input text-base font-bold w-full cursor-pointer bg-white text-cohere-ink border border-cohere-hairline rounded-sm px-3 py-2"
              >
                {Array.from(new Set([awayTeam, ...clubs])).map((c) => (
                  <option key={c} value={c} disabled={c === homeTeam}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Action Button Strip */}
        <div className="mt-5 pt-4 border-t border-cohere-hairline flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-cohere-slate font-mono">
            <Sparkles size={14} className="text-cohere-coral shrink-0" />
            <span>
              {clubFormInfo?.home || clubFormInfo?.away
                ? `${clubFormInfo?.source === "espn_live" ? "Live Table Form" : "Club Rating Baseline"}: ${homeTeam} (${
                    clubFormInfo?.home?.rank ? `#${clubFormInfo.home.rank} • ` : ""
                  }${clubFormInfo?.home?.ppg ?? "-"} PPG) vs ${awayTeam} (${
                    clubFormInfo?.away?.rank ? `#${clubFormInfo.away.rank} • ` : ""
                  }${clubFormInfo?.away?.ppg ?? "-"} PPG)`
                : "Adjust levers below to calibrate pre-match tactical edge"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-sm border border-cohere-hairline bg-cohere-soft-stone p-0.5 text-xs font-mono">
              <button
                type="button"
                onClick={() => setPredictionMode("pre_match")}
                className={`px-2.5 py-1.5 rounded-sm transition-all ${
                  predictionMode === "pre_match"
                    ? "bg-white text-cohere-primary font-bold shadow-xs"
                    : "text-cohere-muted hover:text-cohere-ink"
                }`}
              >
                Pre-Match Forecast
              </button>
              <button
                type="button"
                onClick={() => setPredictionMode("in_play")}
                className={`px-2.5 py-1.5 rounded-sm transition-all ${
                  predictionMode === "in_play"
                    ? "bg-white text-cohere-coral font-bold shadow-xs"
                    : "text-cohere-muted hover:text-cohere-ink"
                }`}
              >
                In-Play Live Sim
              </button>
            </div>
            <button
              type="button"
              onClick={() => syncLiveForm(homeTeam, awayTeam, true)}
              disabled={syncingForm}
              className="button-pill-outline text-xs py-2 px-3.5 flex items-center gap-1.5"
            >
              <RotateCcw size={12} className={syncingForm ? "animate-spin" : ""} />
              <span>{syncingForm ? "Syncing..." : "Sync Live Table Form"}</span>
            </button>
            <button
              type="button"
              onClick={triggerPredict}
              disabled={loading}
              className="button-primary"
            >
            {loading ? (
              <>
                <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>Simulating Match...</span>
              </>
            ) : (
              <>
                <Play size={14} fill="currentColor" />
                <span>Simulate Matchday Outcome</span>
              </>
            )}
            </button>
          </div>
        </div>
        {errorMsg && (
          <div className="mt-3 px-3 py-2 rounded-sm bg-red-500/10 border border-red-500/30 text-xs text-red-600 font-mono">
            {errorMsg}
          </div>
        )}
      </div>

      {/* 2-Column */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Tactical Inputs */}
        <div className="lg:col-span-6 product-card space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-cohere-hairline">
            <div className="text-sm font-bold text-cohere-primary flex items-center gap-2">
              <Flame className="w-4 h-4 text-cohere-coral" />
              {predictionMode === "in_play" ? "In-Play Live Tactical State" : "Pre-Match Tactical Levers"}
            </div>
            {loading && <span className="text-xs text-cohere-coral animate-pulse">Computing XGBoost...</span>}
          </div>

          {/* Possession */}
          <div>
            <div className="flex justify-between text-xs font-semibold mb-1.5">
              <span className="text-cohere-coral font-bold flex items-center gap-1">
                <Image
                  src={getClubCrest(homeTeam)}
                  alt={homeTeam}
                  width={14}
                  height={14}
                  unoptimized
                />
                {homeTeam}: {homePossession}%
              </span>
              <span className="text-cohere-slate font-mono">Expected Possession</span>
              <span className="text-cohere-action-blue font-bold flex items-center gap-1">
                {awayTeam}: {100 - homePossession}%
                <Image
                  src={getClubCrest(awayTeam)}
                  alt={awayTeam}
                  width={14}
                  height={14}
                  unoptimized
                />
              </span>
            </div>
            <input
              type="range"
              min={25}
              max={75}
              value={homePossession}
              onChange={(e) => setHomePossession(Number(e.target.value))}
              className="w-full accent-[#ff7759] cursor-pointer"
            />
          </div>

          {/* Shots */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-xs font-semibold mb-1.5">
                <span className="text-cohere-ink">{homeTeam} Expected Shots</span>
                <span className="text-cohere-coral font-bold">{homeShots}</span>
              </div>
              <input
                type="range"
                min={2}
                max={30}
                value={homeShots}
                onChange={(e) => setHomeShots(Number(e.target.value))}
                className="w-full accent-[#ff7759] cursor-pointer"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs font-semibold mb-1.5">
                <span className="text-cohere-ink">{awayTeam} Expected Shots</span>
                <span className="text-cohere-action-blue font-bold">{awayShots}</span>
              </div>
              <input
                type="range"
                min={2}
                max={30}
                value={awayShots}
                onChange={(e) => setAwayShots(Number(e.target.value))}
                className="w-full accent-[#1863dc] cursor-pointer"
              />
            </div>
          </div>

          {/* Form */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-xs font-semibold mb-1.5">
                <span className="text-cohere-ink">{homeTeam} Form (L5)</span>
                <span className="text-cohere-coral font-bold">{homeForm} / 15 pts</span>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                value={homeForm}
                onChange={(e) => setHomeForm(Number(e.target.value))}
                className="w-full accent-[#ff7759] cursor-pointer"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs font-semibold mb-1.5">
                <span className="text-cohere-ink">{awayTeam} Form (L5)</span>
                <span className="text-cohere-action-blue font-bold">{awayForm} / 15 pts</span>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                value={awayForm}
                onChange={(e) => setAwayForm(Number(e.target.value))}
                className="w-full accent-[#1863dc] cursor-pointer"
              />
            </div>
          </div>

          {/* In-Play Scoreline + Minute (Only when In-Play Live Sim is active) */}
          {predictionMode === "in_play" && (
            <div className="p-3.5 rounded-lg bg-cohere-soft-stone border border-cohere-hairline space-y-3">
              <div className="flex items-center justify-between text-xs font-mono font-bold text-cohere-coral uppercase">
                <span>Live Scoreline & Match Clock</span>
                <span>{matchMinute}&apos;</span>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-cohere-ink">{homeTeam} Live Goals</span>
                    <span className="text-cohere-coral font-bold">{homeGoals}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={5}
                    value={homeGoals}
                    onChange={(e) => setHomeGoals(Number(e.target.value))}
                    className="w-full accent-[#ff7759] cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span className="text-cohere-ink">{awayTeam} Live Goals</span>
                    <span className="text-cohere-action-blue font-bold">{awayGoals}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={5}
                    value={awayGoals}
                    onChange={(e) => setAwayGoals(Number(e.target.value))}
                    className="w-full accent-[#1863dc] cursor-pointer"
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-xs font-semibold mb-1">
                  <span className="text-cohere-ink">Elapsed Match Minute</span>
                  <span className="text-cohere-primary font-bold">{matchMinute}&apos;</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={90}
                  value={matchMinute}
                  onChange={(e) => setMatchMinute(Number(e.target.value))}
                  className="w-full accent-[#39594d] cursor-pointer"
                />
              </div>
            </div>
          )}

          {/* Referee Selection & Impact Levers */}
          <div>
            <div className="flex justify-between text-xs font-semibold mb-1.5">
              <span className="text-cohere-ink">Assigned Match Referee</span>
              <span className="text-cohere-coral font-bold">{selectedReferee.yellows} 🟨/game (Rating: {selectedReferee.strictness})</span>
            </div>
            <select
              value={selectedReferee.name}
              onChange={(e) => {
                const found = REFEREE_OPTIONS.find((r) => r.name === e.target.value);
                if (found) setSelectedReferee(found);
              }}
              className="cohere-input w-full cursor-pointer font-medium bg-white text-cohere-ink border border-cohere-hairline rounded-sm px-3 py-2"
            >
              {REFEREE_OPTIONS.map((r) => (
                <option key={r.name} value={r.name}>
                  {r.name} · {r.yellows} Cards/game (Strictness: {r.strictness})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Right: Outcome */}
        <div className="lg:col-span-6 space-y-5">
          {/* Hero */}
          <div className="agent-console-card p-6 relative overflow-hidden">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs uppercase font-mono tracking-wider font-bold text-cohere-muted">
                {predictionMode === "in_play" ? `In-Play Projected Result (${matchMinute}')` : "Pre-Match Projected Result"}
              </div>
              {prediction?.projected_score && (
                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-sm bg-white/10 text-white border border-white/15">
                  Proj xG: {prediction.projected_score.home_xg.toFixed(2)} – {prediction.projected_score.away_xg.toFixed(2)}
                </span>
              )}
            </div>
            <div className="text-3xl sm:text-4xl text-cohere-coral mt-2 font-display font-medium tracking-tight">
              {outcomeTitle}
            </div>
            <div className="text-xs text-white/80 mt-2 flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1.5">
                <CheckCircle className="w-3.5 h-3.5 text-cohere-coral" />
                Win Confidence: {prediction ? `${prediction.confidence}%` : "—%"}
              </span>
              {prediction?.fair_odds && (
                <span className="font-mono text-white/60">
                  Model-implied odds: {prediction.fair_odds["Home Win"]} / {prediction.fair_odds["Draw"]} / {prediction.fair_odds["Away Win"]}
                </span>
              )}
            </div>
            {prediction?.key_drivers && prediction.key_drivers.length > 0 && (
              <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap gap-1.5">
                {prediction.key_drivers.map((drv) => (
                  <span
                    key={drv}
                    className="text-[11px] font-mono px-2 py-0.5 rounded-sm bg-white/10 text-white/90"
                  >
                    {drv}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Model lean with held-out track record and bookmaker comparison */}
          {prediction?.outcome_signal && (
            <OutcomeSignalCard signal={prediction.outcome_signal} modelInfo={prediction.model_info} />
          )}

          {/* Probability Bars */}
          <div className="cohere-card-white space-y-5">
            <div className="text-sm font-bold text-cohere-primary flex items-center gap-2">
              <BarChart2 className="w-4 h-4 text-cohere-coral" /> 3-Way Probability Matrix
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold mb-1.5 items-center">
                <span className="text-cohere-coral font-bold flex items-center gap-1.5">
                  <Image
                    src={getClubCrest(homeTeam)}
                    alt={homeTeam}
                    width={16}
                    height={16}
                    unoptimized
                  />
                  <span>{homeTeam} Win</span>
                </span>
                <span className="text-cohere-coral font-extrabold">{pHome}%</span>
              </div>
              <div className="h-3 w-full bg-cohere-soft-stone rounded-full overflow-hidden">
                <motion.div
                  className="h-full bg-cohere-coral rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${pHome}%` }}
                  transition={{ duration: 0.4 }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold mb-1.5 items-center">
                <span className="text-cohere-ink font-bold flex items-center gap-1.5">
                  <span className="w-4 h-4 rounded-full bg-cohere-hairline flex items-center justify-center text-[10px] text-cohere-ink font-black">
                    =
                  </span>
                  <span>Draw</span>
                </span>
                <span className="text-cohere-ink font-extrabold">{pDraw}%</span>
              </div>
              <div className="h-3 w-full bg-cohere-soft-stone rounded-full overflow-hidden">
                <motion.div
                  className="h-full bg-cohere-slate rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${pDraw}%` }}
                  transition={{ duration: 0.4 }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-semibold mb-1.5 items-center">
                <span className="text-cohere-action-blue font-bold flex items-center gap-1.5">
                  <Image
                    src={getClubCrest(awayTeam)}
                    alt={awayTeam}
                    width={16}
                    height={16}
                    unoptimized
                  />
                  <span>{awayTeam} Win</span>
                </span>
                <span className="text-cohere-action-blue font-extrabold">{pAway}%</span>
              </div>
              <div className="h-3 w-full bg-cohere-soft-stone rounded-full overflow-hidden">
                <motion.div
                  className="h-full bg-cohere-action-blue rounded-full"
                  initial={{ width: 0 }}
                  animate={{ width: `${pAway}%` }}
                  transition={{ duration: 0.4 }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── Automatic Pre-Match Why & Player-to-Player Comparison ── */}
      {previewIntel && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Why This Team Will Win */}
          <div className="lg:col-span-6 product-card space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-cohere-hairline">
              <div className="text-sm font-bold text-cohere-primary flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-cohere-coral" />
                Why {prediction?.predicted_outcome === "Away Win" ? awayTeam : prediction?.predicted_outcome === "Home Win" ? homeTeam : "This Fixture"} Holds the Edge
              </div>
              <span className="text-[11px] font-mono text-cohere-muted">Auto-Evaluated</span>
            </div>
            <p className="text-xs text-cohere-slate leading-relaxed bg-cohere-soft-stone p-3 rounded border border-cohere-hairline">
              {previewIntel.why_headline}
            </p>
            <div className="space-y-2.5">
              {previewIntel.why_factors.map((f) => (
                <div
                  key={f.title}
                  className="p-3 rounded-lg bg-white border border-cohere-hairline space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-cohere-primary flex items-center gap-1.5">
                      <CheckCircle2 size={13} className="text-cohere-coral shrink-0" />
                      {f.title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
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

          {/* Player-to-Player Comparison Duels */}
          <div className="lg:col-span-6 product-card space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-cohere-hairline">
              <div className="text-sm font-bold text-cohere-primary flex items-center gap-2">
                <Swords className="w-4 h-4 text-cohere-coral" />
                Player-to-Player Battles &amp; Form
              </div>
              <span className="text-[11px] font-mono text-cohere-muted">Key Starters</span>
            </div>
            <div className="space-y-3">
              {previewIntel.player_duels.map((duel) => {
                const hp = duel.home_player;
                const ap = duel.away_player;
                return (
                  <div
                    key={duel.duel_title}
                    className="p-3 rounded-lg border border-cohere-hairline bg-cohere-soft-stone/40 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                      <span className="font-bold uppercase text-cohere-primary">{duel.duel_title}</span>
                      <span className="text-cohere-slate truncate">{duel.summary}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-11 items-center gap-2">
                      <Link
                        href={`/player/${encodeURIComponent(hp.id)}`}
                        className={`sm:col-span-5 p-2 rounded bg-white border flex items-center justify-between gap-2 hover:border-cohere-coral transition-colors ${
                          duel.edge === "home" ? "border-cohere-coral" : "border-cohere-hairline"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-cohere-primary truncate">{hp.name}</div>
                          <div className="text-[10px] font-mono text-cohere-slate">
                            {hp.goals}G • {hp.assists}A • {hp.shots_on_target} SoT
                          </div>
                        </div>
                        <span className="px-1.5 py-0.5 rounded bg-cohere-coral/10 text-cohere-coral font-mono text-[11px] font-bold shrink-0">
                          {hp.form_score}
                        </span>
                      </Link>
                      <div className="sm:col-span-1 text-center font-mono text-[10px] font-bold text-cohere-muted">
                        VS
                      </div>
                      <Link
                        href={`/player/${encodeURIComponent(ap.id)}`}
                        className={`sm:col-span-5 p-2 rounded bg-white border flex items-center justify-between gap-2 hover:border-cohere-action-blue transition-colors ${
                          duel.edge === "away" ? "border-cohere-action-blue" : "border-cohere-hairline"
                        }`}
                      >
                        <span className="px-1.5 py-0.5 rounded bg-cohere-action-blue/10 text-cohere-action-blue font-mono text-[11px] font-bold shrink-0">
                          {ap.form_score}
                        </span>
                        <div className="min-w-0 text-right">
                          <div className="text-xs font-bold text-cohere-primary truncate">{ap.name}</div>
                          <div className="text-[10px] font-mono text-cohere-slate">
                            {ap.goals}G • {ap.assists}A • {ap.shots_on_target} SoT
                          </div>
                        </div>
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── 11v11 Simulated Predicted Heatmap & Player Zone Pitch Canvas ── */}
      <div className="mt-8">
        <PitchCanvas
          homeTeamName={homeTeam}
          awayTeamName={awayTeam}
          homeScore={
            predictionMode === "in_play"
              ? homeGoals
              : Math.round(prediction?.projected_score?.home_xg ?? 2)
          }
          awayScore={
            predictionMode === "in_play"
              ? awayGoals
              : Math.round(prediction?.projected_score?.away_xg ?? 1)
          }
          matchMinute={predictionMode === "in_play" ? `${matchMinute}'` : "PRE-MATCH"}
          homeLineup={previewIntel?.home_lineup}
          awayLineup={previewIntel?.away_lineup}
          homePossession={homePossession}
          homeShots={homeShots}
          awayShots={awayShots}
          homeForm={homeForm}
          awayForm={awayForm}
          homeWinProb={pHome}
          awayWinProb={pAway}
        />
      </div>
    </div>
  );
}
