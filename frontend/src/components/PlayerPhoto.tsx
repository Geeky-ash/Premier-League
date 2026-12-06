"use client";

import { useEffect, useState } from "react";
import { initials } from "@/components/LiveDataBits";

/**
 * A player photo that tries each source in turn (e.g. a curated photo, then ESPN's headshot) and
 * shows initials when none loads. Fills its parent, which sets the size and shape.
 */
export default function PlayerPhoto({ srcs, name, size }: { srcs: (string | null | undefined)[]; name: string; size: number }) {
  const list = srcs.filter((s): s is string => Boolean(s));
  const key = list.join("|");
  const [index, setIndex] = useState(0);
  useEffect(() => setIndex(0), [key]);
  const src = list[index];
  if (!src) {
    return (
      <div
        className="w-full h-full flex items-center justify-center bg-cohere-soft-stone text-cohere-slate font-mono font-bold"
        style={{ fontSize: Math.max(10, size / 3) }}
      >
        {initials(name)}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={name}
      width={size}
      height={size}
      loading="lazy"
      onError={() => setIndex((i) => i + 1)}
      className="w-full h-full object-cover object-top"
    />
  );
}
