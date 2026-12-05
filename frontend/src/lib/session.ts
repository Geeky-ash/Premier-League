/**
 * Browser-side storage for the signed-in analyst session (bearer token + profile).
 * Kept separate from api.ts and favorites.ts so both can read the token without a circular import.
 * Not a "use client" module: api.ts imports it and is also used by server components; every
 * function here is a no-op on the server.
 */

export interface AnalystSession {
  email: string;
  name: string;
  provider: "credentials";
  signedInAt: string;
  token: string;
  /** Token expiry as Unix seconds. */
  expiresAt: number;
}

const AUTH_KEY = "playerstats_session_v2";
const LEGACY_AUTH_KEY = "playerstats_session_v1";

export function loadSession(): AnalystSession | null {
  if (typeof window === "undefined") return null;
  try {
    // Sessions from the old password-less flow carry no token; drop them.
    window.localStorage.removeItem(LEGACY_AUTH_KEY);
    const raw = window.localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AnalystSession;
    if (!parsed?.token || !parsed.expiresAt || parsed.expiresAt * 1000 <= Date.now()) {
      window.localStorage.removeItem(AUTH_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session: AnalystSession): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(AUTH_KEY, JSON.stringify(session));
  window.dispatchEvent(new Event("playerstats:auth-updated"));
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(AUTH_KEY);
  window.dispatchEvent(new Event("playerstats:auth-updated"));
}

export function authHeaders(): Record<string, string> {
  const session = loadSession();
  return session ? { Authorization: `Bearer ${session.token}` } : {};
}
