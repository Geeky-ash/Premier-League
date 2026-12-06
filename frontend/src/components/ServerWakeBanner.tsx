"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { API_BASE } from "@/lib/api";

/** Fired on window when the API answers after it was asleep; pages that failed can retry. */
export const SERVER_READY_EVENT = "server-ready";

const SLOW_AFTER_MS = 3000;
const POLL_EVERY_MS = 5000;
const REQUEST_TIMEOUT_MS = 60000;
const GIVE_UP_AFTER_MS = 3 * 60 * 1000;
const READY_NOTICE_MS = 10000;

async function healthy(): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/health`, { cache: "no-store", signal: ctrl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The free backend sleeps when idle and takes up to a minute to start. If the health check
 * hasn't answered within a few seconds, say so instead of leaving pages empty, keep checking,
 * and tell the pages once it is up.
 */
export default function ServerWakeBanner() {
  const [waking, setWaking] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [gaveUp, setGaveUp] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let done = false;
    let wasSlow = false;
    let readyTimer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const slowTimer = setTimeout(() => {
      if (!done) {
        wasSlow = true;
        setWaking(true);
      }
    }, SLOW_AFTER_MS);
    const tick = setInterval(() => setSeconds(Math.round((Date.now() - started) / 1000)), 1000);

    const finish = (ok: boolean) => {
      done = true;
      clearTimeout(slowTimer);
      clearInterval(tick);
      setWaking(false);
      if (!ok) setGaveUp(true);
      else if (wasSlow) {
        window.dispatchEvent(new Event(SERVER_READY_EVENT));
        setReady(true);
        readyTimer = setTimeout(() => setReady(false), READY_NOTICE_MS);
      }
    };

    (async () => {
      while (!done) {
        if (await healthy()) return finish(true);
        if (done) return;
        // An immediate failure (server unreachable or still booting) counts as waking too.
        wasSlow = true;
        setWaking(true);
        if (Date.now() - started > GIVE_UP_AFTER_MS) return finish(false);
        await new Promise((r) => setTimeout(r, POLL_EVERY_MS));
      }
    })();

    return () => {
      done = true;
      clearTimeout(slowTimer);
      clearTimeout(readyTimer);
      clearInterval(tick);
    };
  }, []);

  if (!waking && !gaveUp && !ready) return null;
  return (
    <div role="status" aria-live="polite" className="fixed bottom-4 inset-x-0 z-50 flex justify-center px-4 pointer-events-none">
      <div className="pointer-events-auto max-w-lg w-full cohere-card-white shadow-lg px-4 py-3 flex items-start gap-3 text-sm">
        {ready ? (
          <>
            <span className="mt-1.5 w-2 h-2 rounded-full bg-cohere-deep-green shrink-0" />
            <div className="flex-1">
              <p className="font-semibold text-cohere-primary">Server is up</p>
              <p className="text-cohere-slate text-xs mt-0.5">If anything on this page is still empty, reload it.</p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="self-center px-3 py-1.5 rounded bg-cohere-primary text-white text-xs font-semibold"
            >
              Reload
            </button>
          </>
        ) : gaveUp ? (
          <>
            <span className="mt-1.5 w-2 h-2 rounded-full bg-cohere-coral shrink-0" />
            <div>
              <p className="font-semibold text-cohere-primary">The server isn&apos;t answering</p>
              <p className="text-cohere-slate text-xs mt-0.5">Live data can&apos;t load right now. Please refresh the page in a few minutes.</p>
            </div>
          </>
        ) : (
          <>
            <Loader2 size={16} className="animate-spin text-cohere-coral mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold text-cohere-primary">
                Server is waking up… <span className="font-mono font-normal text-cohere-slate">{seconds}s</span>
              </p>
              <p className="text-cohere-slate text-xs mt-0.5">
                The free server sleeps when nobody is using it and can take up to a minute to start. This page will load once it&apos;s up.
              </p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
