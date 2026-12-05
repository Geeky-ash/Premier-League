import React from "react";

interface Props {
  /** What on this page is not real data, in plain words. */
  children: React.ReactNode;
}

/**
 * Banner marking features that run on generated (synthetic) demo data or simple heuristics,
 * so they are never mistaken for real player statistics.
 */
export default function DemoDataNotice({ children }: Props) {
  return (
    <div
      role="note"
      className="rounded-md border border-amber-400/60 bg-amber-50/80 px-4 py-2.5 text-xs leading-relaxed text-[#5c4300]"
    >
      <span className="font-mono font-bold uppercase tracking-wider mr-2">Demo data</span>
      {children}
    </div>
  );
}
