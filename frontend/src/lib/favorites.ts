"use client";

import { syncAuthSession, syncFavoriteToggle } from "./api";

export interface FavoriteItem {
  id: string;
  name: string;
  type: "player" | "team";
  subtitle: string;
  href: string;
}

export interface AnalystSession {
  email: string;
  name: string;
  provider: "credentials" | "google" | "github";
  signedInAt: string;
}

const FAVORITES_KEY = "playerstats_favorites_v1";
const AUTH_KEY = "playerstats_session_v1";

const DEFAULT_FAVORITES: FavoriteItem[] = [
  {
    id: "player:bukayo-saka",
    name: "Bukayo Saka",
    type: "player",
    subtitle: "Arsenal • FW",
    href: "/player/bukayo-saka",
  },
  {
    id: "player:cole-palmer",
    name: "Cole Palmer",
    type: "player",
    subtitle: "Chelsea • AM",
    href: "/player/cole-palmer",
  },
  {
    id: "team:chelsea",
    name: "Chelsea FC",
    type: "team",
    subtitle: "Premier League",
    href: "/team/chelsea",
  },
  {
    id: "team:arsenal",
    name: "Arsenal FC",
    type: "team",
    subtitle: "Premier League",
    href: "/team/arsenal",
  },
];

export function loadFavorites(): FavoriteItem[] {
  if (typeof window === "undefined") return DEFAULT_FAVORITES;
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    if (!raw) {
      window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(DEFAULT_FAVORITES));
      return DEFAULT_FAVORITES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : DEFAULT_FAVORITES;
  } catch {
    return DEFAULT_FAVORITES;
  }
}

export function toggleFavorite(item: FavoriteItem): FavoriteItem[] {
  const current = loadFavorites();
  const exists = current.some((f) => f.id === item.id);
  const next = exists ? current.filter((f) => f.id !== item.id) : [item, ...current];
  if (typeof window !== "undefined") {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event("playerstats:favorites-updated"));
    const user = loadSession();
    syncFavoriteToggle(user?.email || "guest", item).catch(() => {});
  }
  return next;
}

export function isFavorited(id: string): boolean {
  return loadFavorites().some((f) => f.id === id);
}

export function loadSession(): AnalystSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as AnalystSession;
  } catch {
    return null;
  }
}

export function saveSession(session: AnalystSession): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(AUTH_KEY, JSON.stringify(session));
  window.dispatchEvent(new Event("playerstats:auth-updated"));
  syncAuthSession({
    email: session.email,
    name: session.name,
    provider: session.provider,
  }).catch(() => {});
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(AUTH_KEY);
  window.dispatchEvent(new Event("playerstats:auth-updated"));
}
