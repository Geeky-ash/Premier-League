"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Camera,
  Check,
  ExternalLink,
  Loader2,
  MapPin,
  Newspaper,
  Pencil,
  Search,
  Star,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import {
  ApiError,
  FavoritePlayerRef,
  GlobalSearchResponse,
  ProfileNewsGroup,
  ProfileNewsResponse,
  ProfileResponse,
  UserProfile,
  fetchGlobalSearch,
  fetchProfile,
  fetchProfileNews,
  removeAvatar,
  slugify,
  updateProfile,
  uploadAvatar,
} from "@/lib/api";
import { getGlobalClubCrest } from "@/lib/logos";
import { AnalystSession, clearSession, loadSession, saveSession } from "@/lib/session";
import AccountSettings from "@/components/AccountSettings";
import TeamMatchStrip from "@/components/TeamMatchStrip";

const MAX_PLAYERS = 10;
const AVATAR_SIZE = 256;
const MAX_SOURCE_IMAGE_BYTES = 10 * 1024 * 1024;

type FormState = {
  name: string;
  bio: string;
  location: string;
  favorite_team: string;
  favorite_team_slug: string;
  favorite_team_crest: string;
  favorite_players: FavoritePlayerRef[];
};

type SearchTeam = GlobalSearchResponse["teams"][number];
type SearchPlayer = GlobalSearchResponse["players"][number];

function formFrom(profile: UserProfile): FormState {
  return {
    name: profile.name,
    bio: profile.bio,
    location: profile.location,
    favorite_team: profile.favoriteTeam,
    favorite_team_slug: profile.favoriteTeamSlug ?? "",
    favorite_team_crest: profile.favoriteTeamCrest ?? "",
    favorite_players: profile.favoritePlayers,
  };
}

const httpsOnly = (url?: string | null) => (url && url.startsWith("https://") ? url : "");

/** "La Liga · Spain"; ESPN's catch-all "World Football" label is left out. */
function teamMeta(t: SearchTeam): string {
  return [t.league, t.country].filter((x) => x && x !== "World Football").join(" · ");
}

/** Worldwide clubs and players from /global/search, debounced, ignoring answers to older queries. */
function useWorldSearch(query: string, enabled: boolean) {
  const [result, setResult] = useState<GlobalSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const q = query.trim();
    if (!enabled || q.length < 2) {
      setResult(null);
      setLoading(false);
      setError("");
      return;
    }
    let stale = false;
    setLoading(true);
    const timer = setTimeout(() => {
      fetchGlobalSearch(q)
        .then((res) => {
          if (!stale) {
            setResult(res);
            setError("");
          }
        })
        .catch(() => {
          if (!stale) setError("Search is unavailable right now. Please try again in a moment.");
        })
        .finally(() => {
          if (!stale) setLoading(false);
        });
    }, 300);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, enabled]);
  return { result, loading, error };
}

function SmallImage({ src, alt, round }: { src: string; alt: string; round?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <span
        className={`w-8 h-8 shrink-0 bg-cohere-soft-stone text-cohere-slate text-[10px] font-mono font-bold flex items-center justify-center ${round ? "rounded-full" : "rounded"}`}
      >
        {initials(alt)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={32}
      height={32}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`w-8 h-8 shrink-0 ${round ? "rounded-full object-cover object-top bg-cohere-soft-stone" : "object-contain"}`}
    />
  );
}

/** Center-crops and shrinks an image file to a 256x256 JPEG data URL in the browser. */
async function resizeToAvatar(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That file could not be read as an image."));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) / 2;
    const sy = (img.naturalHeight - side) / 2;
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser could not process the image.");
    ctx.fillStyle = "#ffffff"; // transparent PNGs become white, not black, as JPEG
    ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
    ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?"
  );
}

function memberSince(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

function Avatar({ profile, size = 112 }: { profile: UserProfile; size?: number }) {
  return profile.avatar ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={profile.avatar}
      alt={`${profile.name}'s profile photo`}
      width={size}
      height={size}
      className="rounded-full object-cover border-4 border-white shadow-md bg-cohere-soft-stone"
      style={{ width: size, height: size }}
    />
  ) : (
    <div
      className="rounded-full bg-cohere-primary text-white font-display font-bold flex items-center justify-center border-4 border-white shadow-md"
      style={{ width: size, height: size, fontSize: size / 2.8 }}
      aria-label={`${profile.name}'s initials`}
    >
      {initials(profile.name)}
    </div>
  );
}

function NewsList({ group, emptyText }: { group: ProfileNewsGroup; emptyText: string }) {
  if (group.items.length === 0) {
    return <p className="text-sm text-cohere-slate py-3">{emptyText}</p>;
  }
  return (
    <ul className="divide-y divide-cohere-hairline">
      {group.items.map((item) => (
        <li key={item.link + item.headline}>
          <a
            href={item.link}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-start justify-between gap-3 py-3 hover:bg-cohere-soft-stone/60 -mx-2 px-2 rounded transition-colors"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-cohere-ink leading-snug group-hover:text-cohere-primary">
                {item.headline}
              </p>
              <p className="mt-1 text-[11px] font-mono text-cohere-slate">
                {item.source}
                {item.timestamp ? ` • ${item.timestamp}` : ""}
              </p>
            </div>
            <ExternalLink size={14} className="shrink-0 mt-1 text-cohere-slate group-hover:text-cohere-primary" />
          </a>
        </li>
      ))}
    </ul>
  );
}

export default function ProfilePage() {
  const [session, setSession] = useState<AnalystSession | null>(null);
  const [checkedSession, setCheckedSession] = useState(false);
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [loadError, setLoadError] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [teamQuery, setTeamQuery] = useState("");
  const [playerQuery, setPlayerQuery] = useState("");
  const [news, setNews] = useState<ProfileNewsResponse | null>(null);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsError, setNewsError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const profile = data?.profile ?? null;

  const handleAuthFailure = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) {
      clearSession();
      setSession(null);
      return true;
    }
    return false;
  }, []);

  const loadNews = useCallback(
    async (p: UserProfile) => {
      if (!p.favoriteTeam && p.favoritePlayers.length === 0) {
        setNews(null);
        return;
      }
      setNewsLoading(true);
      setNewsError("");
      try {
        setNews(await fetchProfileNews());
      } catch (err) {
        if (!handleAuthFailure(err)) setNewsError(err instanceof Error ? err.message : "Could not load your news");
      } finally {
        setNewsLoading(false);
      }
    },
    [handleAuthFailure]
  );

  useEffect(() => {
    const s = loadSession();
    setSession(s);
    setCheckedSession(true);
    if (!s) return;
    fetchProfile()
      .then((res) => {
        setData(res);
        loadNews(res.profile);
      })
      .catch((err) => {
        if (!handleAuthFailure(err)) setLoadError(err instanceof Error ? err.message : "Could not load your profile");
      });
  }, [handleAuthFailure, loadNews]);

  // Clubs and players from every league worldwide, searched as the user types.
  const teamSearch = useWorldSearch(teamQuery, editing);
  const playerSearch = useWorldSearch(playerQuery, editing);

  const teamSuggestions = useMemo(() => (teamSearch.result?.teams ?? []).slice(0, 10), [teamSearch.result]);

  const playerSuggestions = useMemo(() => {
    if (!form) return [];
    const chosen = new Set(form.favorite_players.map((p) => p.id.toLowerCase()));
    const seen = new Set<string>();
    const out: SearchPlayer[] = [];
    for (const p of playerSearch.result?.players ?? []) {
      const id = p.id.toLowerCase();
      if (!p.id || chosen.has(id) || seen.has(id)) continue;
      seen.add(id);
      out.push(p);
      if (out.length >= 10) break;
    }
    return out;
  }, [playerSearch.result, form]);

  const announce = (kind: "ok" | "error", text: string) => {
    setNotice({ kind, text });
    if (kind === "ok") setTimeout(() => setNotice((n) => (n?.text === text ? null : n)), 3000);
  };

  const applyProfile = (next: ProfileResponse) => {
    setData((prev) => ({ ...next, favorites: next.favorites ?? prev?.favorites }));
    window.dispatchEvent(new CustomEvent("playerstats:profile-updated", { detail: next.profile }));
  };

  const startEditing = () => {
    if (!profile) return;
    setForm(formFrom(profile));
    setTeamQuery("");
    setPlayerQuery("");
    setNotice(null);
    setEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || !session) return;
    if (!form.name.trim()) {
      announce("error", "Please enter a display name.");
      return;
    }
    setSaving(true);
    try {
      const res = await updateProfile(form);
      applyProfile(res);
      // Keep the name in the navigation bar in step with the profile.
      const updated = { ...session, name: res.profile.name };
      saveSession(updated);
      setSession(updated);
      setEditing(false);
      announce("ok", "Profile saved.");
      loadNews(res.profile);
    } catch (err) {
      if (!handleAuthFailure(err)) announce("error", err instanceof Error ? err.message : "Could not save your profile");
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow choosing the same file again
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      announce("error", "Please choose an image file (JPEG, PNG or WebP).");
      return;
    }
    if (file.size > MAX_SOURCE_IMAGE_BYTES) {
      announce("error", "That image is larger than 10 MB. Please choose a smaller one.");
      return;
    }
    setPhotoBusy(true);
    try {
      applyProfile(await uploadAvatar(await resizeToAvatar(file)));
      announce("ok", "Profile photo updated.");
    } catch (err) {
      if (!handleAuthFailure(err)) announce("error", err instanceof Error ? err.message : "Could not upload the photo");
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRemovePhoto = async () => {
    setPhotoBusy(true);
    try {
      applyProfile(await removeAvatar());
      announce("ok", "Profile photo removed.");
    } catch (err) {
      if (!handleAuthFailure(err)) announce("error", err instanceof Error ? err.message : "Could not remove the photo");
    } finally {
      setPhotoBusy(false);
    }
  };

  const chooseTeam = (t: SearchTeam | null) => {
    if (!form) return;
    setForm({
      ...form,
      favorite_team: t?.name ?? "",
      favorite_team_slug: t?.slug ?? "",
      favorite_team_crest: httpsOnly(t?.crest),
    });
    setTeamQuery("");
  };

  const addPlayer = (p: SearchPlayer) => {
    if (!form || form.favorite_players.length >= MAX_PLAYERS) return;
    const ref: FavoritePlayerRef = { id: p.id.slice(0, 120), name: p.name, club: (p.club || "").slice(0, 80) };
    const photo = httpsOnly(p.photo);
    if (photo) ref.photo = photo;
    setForm({ ...form, favorite_players: [...form.favorite_players, ref] });
    setPlayerQuery("");
  };

  const removePlayer = (id: string) => {
    if (!form) return;
    setForm({ ...form, favorite_players: form.favorite_players.filter((p) => p.id !== id) });
  };

  /* ── Signed out ── */
  if (checkedSession && !session) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="bg-white border border-cohere-hairline rounded-lg p-8 text-center shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-full bg-cohere-soft-stone flex items-center justify-center">
            <UserRound className="text-cohere-primary" size={28} />
          </div>
          <h1 className="font-display font-bold text-2xl text-cohere-primary mt-4">Your profile</h1>
          <p className="text-sm text-cohere-slate mt-2">
            Sign in to set your favourite team and players, add a profile photo and get news picked for you.
          </p>
          <Link
            href="/auth"
            className="inline-flex mt-6 px-5 py-2.5 rounded bg-cohere-primary text-white font-semibold text-sm hover:opacity-90"
          >
            Sign in or create an account
          </Link>
        </div>
      </div>
    );
  }

  /* ── Loading / error ── */
  if (!profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        {loadError ? (
          <div className="bg-white border border-cohere-hairline rounded-lg p-8 shadow-sm">
            <p className="text-cohere-ink font-semibold">{loadError}</p>
            <p className="text-sm text-cohere-slate mt-2">
              The server may be waking up, which can take about a minute. Please try again.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 px-4 py-2 rounded bg-cohere-primary text-white text-sm font-semibold"
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 text-cohere-slate text-sm">
            <Loader2 className="animate-spin" size={18} /> Loading your profile…
          </div>
        )}
      </div>
    );
  }

  const teamSlug = profile.favoriteTeam ? profile.favoriteTeamSlug || slugify(profile.favoriteTeam) : "";
  const teamCrest = profile.favoriteTeam ? profile.favoriteTeamCrest || getGlobalClubCrest(profile.favoriteTeam) : "";
  const starred = data?.favorites ?? [];
  const since = memberSince(profile.createdAt);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {notice && (
        <div
          role={notice.kind === "error" ? "alert" : "status"}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded border text-sm ${
            notice.kind === "ok"
              ? "bg-[#edfce9] border-[#003c33]/20 text-[#003c33]"
              : "bg-[#fff1ee] border-cohere-coral/40 text-[#8a2b17]"
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message">
            <X size={16} />
          </button>
        </div>
      )}

      {/* ── Header card ── */}
      <section className="bg-white border border-cohere-hairline rounded-lg shadow-sm overflow-hidden">
        <div className="h-24 sm:h-28 bg-gradient-to-r from-cohere-primary to-cohere-deep-green" />
        <div className="px-5 sm:px-8 pb-6 flex flex-col sm:flex-row sm:items-start gap-4 sm:gap-6">
          <div className="relative w-fit -mt-14 shrink-0">
            <Avatar profile={profile} />
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={photoBusy}
              className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-cohere-primary text-white flex items-center justify-center shadow hover:opacity-90 disabled:opacity-60"
              aria-label="Change profile photo"
              title="Change profile photo"
            >
              {photoBusy ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handlePhotoChosen}
            />
          </div>
          <div className="flex-1 min-w-0 sm:pt-4">
            <h1 className="font-display font-bold text-2xl sm:text-3xl text-cohere-primary break-words">{profile.name}</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-cohere-slate mt-1">
              <span className="break-all">{profile.email}</span>
              {profile.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin size={12} /> {profile.location}
                </span>
              )}
              {since && <span>Member since {since}</span>}
            </div>
            {profile.bio && <p className="text-sm text-cohere-ink mt-3 max-w-2xl whitespace-pre-line">{profile.bio}</p>}
          </div>
          <div className="flex flex-wrap gap-2 sm:pt-4">
            {profile.avatar && (
              <button
                type="button"
                onClick={handleRemovePhoto}
                disabled={photoBusy}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-cohere-hairline text-xs font-semibold text-cohere-ink hover:bg-cohere-soft-stone disabled:opacity-60"
              >
                <Trash2 size={14} /> Remove photo
              </button>
            )}
            {!editing && (
              <button
                type="button"
                onClick={startEditing}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-cohere-primary text-white text-xs font-semibold hover:opacity-90"
              >
                <Pencil size={14} /> Edit profile
              </button>
            )}
          </div>
        </div>
      </section>

      {/* ── Edit form ── */}
      {editing && form && (
        <form onSubmit={handleSave} className="bg-white border border-cohere-hairline rounded-lg shadow-sm p-5 sm:p-8 space-y-5">
          <h2 className="font-display font-bold text-xl text-cohere-primary">Edit profile</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <label className="block">
              <span className="text-xs font-mono uppercase tracking-wider text-cohere-slate">Display name</span>
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                maxLength={120}
                required
                className="mt-1 w-full px-3 py-2 rounded border border-cohere-hairline text-sm focus:outline-none focus:ring-2 focus:ring-cohere-primary/30"
              />
            </label>
            <label className="block">
              <span className="text-xs font-mono uppercase tracking-wider text-cohere-slate">Location</span>
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                maxLength={80}
                placeholder="e.g. London, UK"
                className="mt-1 w-full px-3 py-2 rounded border border-cohere-hairline text-sm focus:outline-none focus:ring-2 focus:ring-cohere-primary/30"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-xs font-mono uppercase tracking-wider text-cohere-slate">About you</span>
            <textarea
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              maxLength={280}
              rows={3}
              placeholder="A line or two about you as a fan"
              className="mt-1 w-full px-3 py-2 rounded border border-cohere-hairline text-sm focus:outline-none focus:ring-2 focus:ring-cohere-primary/30"
            />
            <span className="block text-right text-[11px] font-mono text-cohere-slate">{form.bio.length}/280</span>
          </label>

          <div>
            <span className="text-xs font-mono uppercase tracking-wider text-cohere-slate">Favourite team</span>
            {form.favorite_team ? (
              <div className="mt-2 flex items-center justify-between gap-3 px-3 py-2 rounded border border-cohere-hairline bg-cohere-soft-stone/50">
                <span className="flex items-center gap-2 min-w-0">
                  <SmallImage src={form.favorite_team_crest || getGlobalClubCrest(form.favorite_team)} alt={form.favorite_team} />
                  <span className="text-sm font-medium text-cohere-ink truncate">{form.favorite_team}</span>
                </span>
                <button
                  type="button"
                  onClick={() => chooseTeam(null)}
                  className="text-xs font-semibold text-cohere-slate hover:text-cohere-primary inline-flex items-center gap-1"
                  aria-label="Clear favourite team"
                >
                  <X size={12} /> Clear
                </button>
              </div>
            ) : (
              <p className="text-xs text-cohere-slate mt-1">No favourite team yet.</p>
            )}
            <div className="relative mt-2">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-cohere-slate pointer-events-none" />
              <input
                value={teamQuery}
                onChange={(e) => setTeamQuery(e.target.value)}
                placeholder={form.favorite_team ? "Search to change: any club or national team worldwide…" : "Search any club or national team worldwide…"}
                className="w-full pl-9 pr-9 py-2 rounded border border-cohere-hairline text-sm focus:outline-none focus:ring-2 focus:ring-cohere-primary/30"
                aria-label="Search teams"
              />
              {teamSearch.loading && (
                <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-cohere-slate" />
              )}
              {teamQuery.trim().length >= 2 && teamSuggestions.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full bg-white border border-cohere-hairline rounded shadow-lg max-h-72 overflow-auto">
                  {teamSuggestions.map((t) => (
                    <li key={t.slug + t.name}>
                      <button
                        type="button"
                        onClick={() => chooseTeam(t)}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-cohere-soft-stone flex items-center gap-3"
                      >
                        <SmallImage src={httpsOnly(t.crest)} alt={t.name} />
                        <span className="min-w-0">
                          <span className="block font-medium text-cohere-ink truncate">{t.name}</span>
                          {teamMeta(t) && <span className="block text-xs text-cohere-slate font-mono truncate">{teamMeta(t)}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {teamSearch.error && <p className="text-xs text-[#8a2b17] mt-1">{teamSearch.error}</p>}
            {teamQuery.trim().length >= 2 && !teamSearch.loading && !teamSearch.error && teamSearch.result && teamSuggestions.length === 0 && (
              <p className="text-xs text-cohere-slate mt-1">No teams match “{teamQuery.trim()}”.</p>
            )}
          </div>

          <div>
            <span className="text-xs font-mono uppercase tracking-wider text-cohere-slate">
              Favourite players ({form.favorite_players.length}/{MAX_PLAYERS})
            </span>
            <div className="flex flex-wrap gap-2 mt-2">
              {form.favorite_players.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1.5 pl-1.5 pr-1.5 py-1 rounded-full bg-cohere-soft-stone border border-cohere-hairline text-xs"
                >
                  {p.photo ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.photo} alt="" width={20} height={20} className="w-5 h-5 rounded-full object-cover object-top bg-white" />
                  ) : (
                    <span className="w-1.5" />
                  )}
                  {p.name}
                  {p.club && <span className="text-cohere-slate">· {p.club}</span>}
                  <button
                    type="button"
                    onClick={() => removePlayer(p.id)}
                    className="w-5 h-5 rounded-full hover:bg-cohere-hairline flex items-center justify-center"
                    aria-label={`Remove ${p.name}`}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
            {form.favorite_players.length < MAX_PLAYERS && (
              <div className="relative mt-2">
                <Search size={14} className="absolute left-3 top-[18px] -translate-y-1/2 text-cohere-slate pointer-events-none" />
                <input
                  value={playerQuery}
                  onChange={(e) => setPlayerQuery(e.target.value)}
                  placeholder="Search any player in the world…"
                  className="w-full pl-9 pr-9 py-2 rounded border border-cohere-hairline text-sm focus:outline-none focus:ring-2 focus:ring-cohere-primary/30"
                  aria-label="Search players to add"
                />
                {playerSearch.loading && (
                  <Loader2 size={14} className="absolute right-3 top-[18px] -translate-y-1/2 animate-spin text-cohere-slate" />
                )}
                {playerQuery.trim().length >= 2 && playerSuggestions.length > 0 && (
                  <ul className="absolute z-20 mt-1 w-full bg-white border border-cohere-hairline rounded shadow-lg max-h-72 overflow-auto">
                    {playerSuggestions.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => addPlayer(p)}
                          className="w-full text-left px-3 py-2 text-sm hover:bg-cohere-soft-stone flex items-center gap-3"
                        >
                          <SmallImage src={httpsOnly(p.photo)} alt={p.name} round />
                          <span className="min-w-0">
                            <span className="block font-medium text-cohere-ink truncate">{p.name}</span>
                            <span className="block text-xs text-cohere-slate font-mono truncate">
                              {[p.club, p.position, p.country].filter(Boolean).join(" · ")}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {playerSearch.error && <p className="text-xs text-[#8a2b17] mt-1">{playerSearch.error}</p>}
                {playerQuery.trim().length >= 2 && !playerSearch.loading && !playerSearch.error && playerSearch.result && playerSuggestions.length === 0 && (
                  <p className="text-xs text-cohere-slate mt-1">No players match “{playerQuery.trim()}”.</p>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-cohere-hairline">
            <button
              type="button"
              onClick={() => setEditing(false)}
              disabled={saving}
              className="px-4 py-2 rounded border border-cohere-hairline text-sm font-semibold text-cohere-ink hover:bg-cohere-soft-stone"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-cohere-primary text-white text-sm font-semibold hover:opacity-90 disabled:opacity-60"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save changes
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* ── Favourites column ── */}
        <aside className="space-y-6">
          <section className="bg-white border border-cohere-hairline rounded-lg shadow-sm p-5">
            <h2 className="text-xs font-mono uppercase tracking-wider text-cohere-slate">Favourite team</h2>
            {profile.favoriteTeam ? (
              <Link
                href={`/team/${teamSlug}`}
                className="mt-3 flex items-center gap-3 p-3 rounded border border-cohere-hairline hover:bg-cohere-soft-stone transition-colors"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={teamCrest} alt="" width={40} height={40} className="w-10 h-10 object-contain" />
                <div>
                  <p className="font-display font-bold text-cohere-primary">{profile.favoriteTeam}</p>
                  <p className="text-[11px] font-mono text-cohere-slate">Open team page →</p>
                </div>
              </Link>
            ) : null}
            {profile.favoriteTeam && teamSlug ? (
              <TeamMatchStrip slug={teamSlug} />
            ) : profile.favoriteTeam ? null : (
              <p className="text-sm text-cohere-slate mt-2">
                No team chosen yet.{" "}
                <button type="button" onClick={startEditing} className="text-cohere-primary font-semibold underline">
                  Pick one
                </button>
              </p>
            )}
          </section>

          <section className="bg-white border border-cohere-hairline rounded-lg shadow-sm p-5">
            <h2 className="text-xs font-mono uppercase tracking-wider text-cohere-slate">Favourite players</h2>
            {profile.favoritePlayers.length ? (
              <ul className="mt-3 space-y-2">
                {profile.favoritePlayers.map((p) => (
                  <li key={p.id}>
                    <Link
                      href={`/player/${encodeURIComponent(p.id)}`}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded border border-cohere-hairline hover:bg-cohere-soft-stone text-sm"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {p.photo && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={p.photo} alt="" width={24} height={24} className="w-6 h-6 rounded-full object-cover object-top bg-cohere-soft-stone shrink-0" />
                        )}
                        <span className="font-medium text-cohere-ink truncate">{p.name}</span>
                      </span>
                      <span className="text-[11px] font-mono text-cohere-slate truncate">{p.club}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-cohere-slate mt-2">
                No players chosen yet.{" "}
                <button type="button" onClick={startEditing} className="text-cohere-primary font-semibold underline">
                  Add some
                </button>
              </p>
            )}
          </section>

          {starred.length > 0 && (
            <section className="bg-white border border-cohere-hairline rounded-lg shadow-sm p-5">
              <h2 className="text-xs font-mono uppercase tracking-wider text-cohere-slate inline-flex items-center gap-1.5">
                <Star size={12} /> Starred
              </h2>
              <ul className="mt-3 space-y-1.5">
                {starred.map((f) => (
                  <li key={f.id}>
                    <Link href={f.href} className="flex justify-between gap-2 text-sm hover:text-cohere-primary">
                      <span className="font-medium">{f.name}</span>
                      <span className="text-[11px] font-mono text-cohere-slate">{f.subtitle}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>

        {/* ── Personalised news ── */}
        <section className="lg:col-span-2 bg-white border border-cohere-hairline rounded-lg shadow-sm p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display font-bold text-xl text-cohere-primary inline-flex items-center gap-2">
              <Newspaper size={20} /> Your news
            </h2>
            {(profile.favoriteTeam || profile.favoritePlayers.length > 0) && (
              <button
                type="button"
                onClick={() => loadNews(profile)}
                disabled={newsLoading}
                className="text-xs font-mono text-cohere-slate hover:text-cohere-primary disabled:opacity-60"
              >
                {newsLoading ? "Refreshing…" : "Refresh"}
              </button>
            )}
          </div>

          {!profile.favoriteTeam && profile.favoritePlayers.length === 0 ? (
            <p className="text-sm text-cohere-slate mt-4">
              Choose a favourite team and players and their latest headlines will appear here.{" "}
              <button type="button" onClick={startEditing} className="text-cohere-primary font-semibold underline">
                Set favourites
              </button>
            </p>
          ) : newsLoading && !news ? (
            <div className="flex items-center gap-2 text-cohere-slate text-sm mt-6">
              <Loader2 className="animate-spin" size={16} /> Finding the latest headlines…
            </div>
          ) : newsError ? (
            <p className="text-sm text-[#8a2b17] mt-4">{newsError}</p>
          ) : news ? (
            <div className="mt-4 space-y-6">
              {news.team && (
                <div>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-cohere-slate border-b border-cohere-hairline pb-2">
                    {news.team.name}
                  </h3>
                  <NewsList group={news.team} emptyText={`No recent headlines about ${news.team.name}.`} />
                </div>
              )}
              {news.players.map((g) => (
                <div key={g.name}>
                  <h3 className="text-xs font-mono uppercase tracking-wider text-cohere-slate border-b border-cohere-hairline pb-2">
                    {g.name}
                  </h3>
                  <NewsList group={g} emptyText={`No recent headlines about ${g.name}.`} />
                </div>
              ))}
              <p className="text-[11px] font-mono text-cohere-slate">
                Headlines from Google News, refreshed every 15 minutes. Links open the original article.
              </p>
            </div>
          ) : null}
        </section>
      </div>

      <AccountSettings
        profile={profile}
        emailAvailable={Boolean(data?.email_available)}
        onProfile={(p) => setData((prev) => (prev ? { ...prev, profile: p } : prev))}
      />
    </div>
  );
}
