"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AppNotification, fetchNotifications, markNotificationsRead } from "@/lib/api";

const POLL_MS = 60_000;

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `${hours}h ago` : new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/**
 * Goal alerts for the signed-in user. Checks every minute while the tab is visible and, if the
 * user allowed it, shows a browser notification for each new alert.
 */
export default function NotificationBell() {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const seen = useRef<Set<number> | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetchNotifications();
      const known = seen.current;
      if (known && typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
        for (const n of res.notifications) {
          if (!n.read && !known.has(n.id)) new Notification(n.title, { body: n.body, tag: `ps-${n.id}` });
        }
      }
      seen.current = new Set(res.notifications.map((n) => n.id));
      setItems(res.notifications);
      setUnread(res.unread);
    } catch {
      /* signed out, server asleep or offline: try again on the next tick */
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && unread > 0) {
      setUnread(0);
      markNotificationsRead().catch(() => undefined);
    }
  };

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={toggle}
        className="relative w-9 h-9 rounded flex items-center justify-center text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors"
        title="Goal alerts"
        aria-label={unread ? `Goal alerts, ${unread} new` : "Goal alerts"}
      >
        <span className="material-symbols-outlined text-[20px]">notifications</span>
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-0.5 rounded-full bg-[#ff7759] text-white text-[9px] font-mono font-bold flex items-center justify-center">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 rounded bg-surface-container-lowest border border-outline-variant shadow-lg p-3 z-50 animate-slide-up">
          <div className="flex items-center justify-between font-label-xs text-label-xs uppercase tracking-wider text-outline pb-2 border-b border-outline-variant">
            <span>Goal alerts</span>
            <Link href="/profile" onClick={() => setOpen(false)} className="normal-case font-mono text-[10px] hover:text-secondary">
              Settings
            </Link>
          </div>
          {items.length === 0 ? (
            <p className="text-xs text-on-surface-variant py-4 text-center">
              No alerts yet. When your favourite team or players score in a live match, it shows up here.
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant max-h-80 overflow-y-auto mt-1">
              {items.map((n) => (
                <li key={n.id}>
                  <Link href={n.href || "/profile"} onClick={() => setOpen(false)} className="block py-2 text-xs hover:text-secondary">
                    <div className="flex justify-between gap-2">
                      <span className={`font-semibold text-on-surface ${n.read ? "" : "before:content-['●'] before:text-[#ff7759] before:mr-1"}`}>{n.title}</span>
                      <span className="text-[10px] font-mono text-outline whitespace-nowrap">{ago(n.created_at)}</span>
                    </div>
                    <div className="text-[11px] text-on-surface-variant mt-0.5">{n.body}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
