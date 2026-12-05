"use client";

import { syncFavoriteToggle } from "./api";
import { loadSession } from "./session";

export type { AnalystSession } from "./session";
export { loadSession, saveSession, clearSession } from "./session";

export interface FavoriteItem {
  id: string;
  name: string;
  type: "player" | "team";
  subtitle: string;
  href: string;
}

const FAVORITES_KEY = "playerstats_favorites_v1";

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
    // Only signed-in users have a server-side copy; guests keep favorites in this browser only.
    if (loadSession()) {
      syncFavoriteToggle(item).catch(() => {});
    }
  }
  return next;
}

export function isFavorited(id: string): boolean {
  return loadFavorites().some((f) => f.id === id);
}
