"use client";

import React from "react";
import Link from "next/link";
import { Loader2, Radio } from "lucide-react";
import { fetchTeamProfile, TeamMatch, TeamProfileResponse } from "@/lib/api";
import { Crest, RESULT_STYLE, kickoff, shortDate, useLiveData } from "@/components/LiveDataBits";

function Opponent({ m }: { m: TeamMatch }) {
  return (
    <span className="flex items-center gap-1.5 min-w-0">
      <span className="text-[10px] font-mono text-cohere-muted">{m.venue === "H" ? "vs" : "@"}</span>
      <Crest src={m.opponent.logo} name={m.opponent.name} size={16} />
      <span className="truncate font-medium text-cohere-ink">{m.opponent.name}</span>
    </span>
  );
}

/** The favourite team's live game, next fixture and last result (ESPN, via the team page data). */
export default function TeamMatchStrip({ slug }: { slug: string }) {
  const { data, error, loading } = useLiveData<TeamProfileResponse>(slug, fetchTeamProfile);

  if (loading && !data) {
    return (
      <p className="mt-3 flex items-center gap-2 text-[12px] text-cohere-slate">
        <Loader2 size={12} className="animate-spin" /> Loading matches…
      </p>
    );
  }
  if (error || !data) {
    return (
      <p className="mt-3 text-[12px] text-cohere-slate">
        {error?.status === 404 ? "Match data isn't available for this team." : "Couldn't load this team's matches right now."}
      </p>
    );
  }

  const live = data.fixtures.find((f) => f.live || f.state === "in");
  const next = data.fixtures.find((f) => f.state === "pre");
  const last = [...data.results].sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!live && !next && !last) return <p className="mt-3 text-[12px] text-cohere-slate">No recent or upcoming matches listed.</p>;

  return (
    <ul className="mt-3 divide-y divide-cohere-hairline border border-cohere-hairline rounded text-[13px]">
      {live && (
        <li className="px-3 py-2">
          <div className="flex items-center justify-between text-[10px] font-mono font-bold text-cohere-coral mb-1">
            <span className="inline-flex items-center gap-1">
              <Radio size={10} /> LIVE {live.status_detail}
            </span>
            <span className="text-cohere-slate font-normal truncate ml-2">{live.competition}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <Opponent m={live} />
            <span className="font-mono font-bold">
              {live.goals_for ?? 0}–{live.goals_against ?? 0}
            </span>
          </div>
        </li>
      )}
      {next && (
        <li className="px-3 py-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-cohere-slate mb-1">
            <span className="font-bold uppercase tracking-wider">Next</span>
            <span className="truncate ml-2">{next.competition}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <Opponent m={next} />
            <span className="text-[11px] font-mono text-cohere-slate whitespace-nowrap">{kickoff(next.date)}</span>
          </div>
        </li>
      )}
      {last && (
        <li className="px-3 py-2">
          <div className="flex items-center justify-between text-[10px] font-mono text-cohere-slate mb-1">
            <span className="font-bold uppercase tracking-wider">Last result</span>
            <span className="truncate ml-2">
              {last.competition} · {shortDate(last.date)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <Opponent m={last} />
            <span className="flex items-center gap-1.5 font-mono font-bold">
              <span className={`inline-flex w-5 h-5 items-center justify-center rounded text-[10px] ${RESULT_STYLE[last.result]}`}>{last.result}</span>
              {last.goals_for}–{last.goals_against}
            </span>
          </div>
        </li>
      )}
      <li className="px-3 py-1.5 text-right">
        <Link href={`/team/${slug}`} className="text-[11px] font-mono text-cohere-slate hover:text-cohere-primary">
          All fixtures and results →
        </Link>
      </li>
    </ul>
  );
}
