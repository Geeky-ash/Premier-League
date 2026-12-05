"use client";

import React from "react";
import type { MatchOutcomeSignal, MatchModelInfo } from "@/lib/api";

interface Props {
  signal: MatchOutcomeSignal;
  modelInfo?: MatchModelInfo | null;
  compact?: boolean;
}

const TIER_STYLES: Record<MatchOutcomeSignal["tier"], string> = {
  STRONG_LEAN: "bg-[#edfce9] border-[#003c33]/25",
  LEAN: "bg-white border-cohere-coral/35",
  TOSS_UP: "bg-amber-50/75 border-amber-400/50",
};

/**
 * Shows the model's pre-match lean with its held-out track record, the bookmaker comparison,
 * and a responsible-gambling disclaimer. Wording is descriptive, never a betting recommendation.
 */
export default function OutcomeSignalCard({ signal, modelInfo, compact = false }: Props) {
  const textSize = compact ? "text-[11px]" : "text-xs";

  return (
    <div className={`rounded-lg p-4 border space-y-2 ${TIER_STYLES[signal.tier]}`}>
      <div className={`flex flex-wrap items-center justify-between gap-2 ${textSize} font-mono`}>
        <span className="font-bold uppercase text-cohere-primary">{signal.label}</span>
        <span className="px-2 py-0.5 rounded bg-white border border-cohere-hairline font-bold text-cohere-primary">
          {signal.model_pick} • {signal.model_pick_prob}%
        </span>
      </div>

      <p className={`${textSize} text-cohere-ink leading-relaxed`}>{signal.advisory}</p>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-cohere-hairline/70 text-[11px] font-mono text-cohere-slate">
        <span>
          {signal.double_chance_label}: {signal.double_chance_prob}% (model-implied odds {signal.double_chance_model_odds})
        </span>
        {modelInfo && modelInfo.test_matches != null && (
          <span>
            Held-out test: {modelInfo.test_matches} matches • model {modelInfo.test_accuracy_pct}% vs bookmakers{" "}
            {modelInfo.market_accuracy_pct}%
          </span>
        )}
      </div>

      <p className="text-[10px] leading-relaxed text-cohere-slate pt-1.5 border-t border-cohere-hairline/70">
        {signal.disclaimer}
      </p>
    </div>
  );
}
