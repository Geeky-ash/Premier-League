"use client";

import React, { useEffect, useState } from "react";
import { Loader2, RotateCcw, Shield } from "lucide-react";
import { ApiError } from "@/lib/api";
import { SERVER_READY_EVENT } from "@/components/ServerWakeBanner";

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

/** An ESPN crest, logo or photo; the name's initials when there is none or it fails to load. */
export function Crest({ src, name, size, round }: { src?: string | null; name: string; size: number; round?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <span
        className="inline-flex items-center justify-center rounded-full bg-cohere-soft-stone text-cohere-slate font-mono font-bold shrink-0"
        style={{ width: size, height: size, fontSize: Math.max(8, size / 2.8) }}
        aria-hidden="true"
      >
        {initials(name)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      className={`shrink-0 ${round ? "rounded-full object-cover object-top bg-cohere-soft-stone" : "object-contain"}`}
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  );
}

export function LoadingState({ text }: { text: string }) {
  return (
    <div className="py-24 flex flex-col items-center gap-3 text-cohere-slate text-sm font-mono">
      <Loader2 className="animate-spin" size={20} />
      {text}
    </div>
  );
}

export type LoadError = { status: number; message: string };

/** Turns a fetch failure into something readable; network failures have no status. */
export function toLoadError(err: unknown): LoadError {
  if (err instanceof ApiError) return { status: err.status, message: err.message };
  return { status: 0, message: "Couldn't reach the server." };
}

export function ErrorState({
  error,
  notFoundTitle,
  notFoundHint,
  failTitle,
  onRetry,
}: {
  error: LoadError | null;
  notFoundTitle: string;
  notFoundHint: string;
  failTitle: string;
  onRetry: () => void;
}) {
  const notFound = error?.status === 404;
  return (
    <div className="max-w-xl mx-auto py-16 px-4">
      <div className="cohere-card-white p-8 text-center space-y-3">
        <Shield className="mx-auto text-cohere-slate" size={28} />
        <h1 className="text-xl font-display font-medium text-cohere-primary">{notFound ? notFoundTitle : failTitle}</h1>
        <p className="text-sm text-cohere-slate">
          {notFound
            ? notFoundHint
            : `${error?.message || "The live data service didn't respond."} It may be starting up; please try again in a moment.`}
        </p>
        {!notFound && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-cohere-primary text-white text-sm font-semibold"
          >
            <RotateCcw size={14} /> Try again
          </button>
        )}
      </div>
    </div>
  );
}

export const RESULT_STYLE: Record<string, string> = {
  W: "bg-cohere-deep-green text-white",
  D: "bg-cohere-slate text-white",
  L: "bg-cohere-coral text-white",
};

export function shortDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function kickoff(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Date to be confirmed";
  return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Fetches once per key (and again on retry), ignoring answers that arrive after the key changed. */
export function useLiveData<T>(key: string, load: (key: string) => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<LoadError | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    load(key)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setData(null);
        setError(toLoadError(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // `load` is fixed per page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  // If this failed because the server was asleep, try again as soon as it is up.
  useEffect(() => {
    if (!error || error.status === 404) return;
    const again = () => setAttempt((n) => n + 1);
    window.addEventListener(SERVER_READY_EVENT, again);
    return () => window.removeEventListener(SERVER_READY_EVENT, again);
  }, [error]);
  return { data, error, loading, retry: () => setAttempt((n) => n + 1) };
}
