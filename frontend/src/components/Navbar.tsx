"use client";

import React, { useState, useEffect, useRef } from "react";
import NotificationBell from "@/components/NotificationBell";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GLOBAL_LEAGUES, getLeagueLogo, getLeagueFallbackLogo } from "@/lib/logos";
import { fetchLiveNews, fetchProfile, ApiError } from "@/lib/api";
import {
  FavoriteItem,
  AnalystSession,
  loadFavorites,
  toggleFavorite,
  loadSession,
  clearSession,
} from "@/lib/favorites";
import GlobalSearchModal from "@/components/GlobalSearchModal";
import AuthModal from "@/components/AuthModal";
import NewsDetailModal, { NewsItem } from "@/components/NewsDetailModal";

const FALLBACK_NEWS: NewsItem[] = [
  {
    id: "n1",
    category: "TRANSFERS",
    club: "Real Madrid",
    headline: "Real Madrid agree €110M terms for RB Leipzig CB prospect",
    summary:
      "Real Madrid's recruitment department has finalized preliminary structure for a €110M defensive reinforcement package ahead of the upcoming registration window.",
    timestamp: "4m ago",
    source: "Opta Transfer Wire",
  },
  {
    id: "n2",
    category: "PREMIER LEAGUE",
    club: "Arsenal",
    headline: "Arsenal v Man City: Tactical possession model predicts 1.94 xG vs 1.82 xG",
    summary:
      "Pre-match possession vector modeling indicates balanced midfield progression with high wing-zone overload risk in the final third.",
    timestamp: "12m ago",
    source: "PlayerStats Telemetry",
  },
  {
    id: "n3",
    category: "LA LIGA",
    club: "FC Barcelona",
    headline: "FC Barcelona submit official squad list with 4 youth telemetry markers",
    summary:
      "Hans-Dieter Flick's matchday squad registers four La Masia academy graduates with optical sprint metrics above 33.4 km/h.",
    timestamp: "26m ago",
    source: "La Liga Official Feed",
  },
  {
    id: "n4",
    category: "TRANSFERS",
    club: "Bayern Munich",
    headline: "Bayern Munich open valuation audit for defensive midfielder index",
    summary:
      "Regularized Ridge regression valuations highlight top-quartile ball-winning midfielders under age 24 across Europe's top 5 leagues.",
    timestamp: "35m ago",
    source: "Bundesliga Desk",
  },
];

const ANALYTICS_ROUTES = [
  { href: "/leaderboards", label: "Season Leaderboards", tag: "STATS" },
  { href: "/match-predictor", label: "Match Outcome Predictor", tag: "XGBOOST" },
  { href: "/comparison", label: "1v1 Player Comparison", tag: "RADAR" },
  { href: "/opposition", label: "Opposition Conceded Map", tag: "HEATMAP" },
  { href: "/transfer-predictor", label: "Transfer Value Predictor", tag: "RIDGE" },
];

export default function Navbar() {
  const pathname = usePathname();
  const [leaguesOpen, setLeaguesOpen] = useState(false);
  const [propsOpen, setPropsOpen] = useState(false);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [selectedNews, setSelectedNews] = useState<NewsItem | null>(null);
  const [newsItems, setNewsItems] = useState<NewsItem[]>(FALLBACK_NEWS);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [session, setSession] = useState<AnalystSession | null>(null);

  const leaguesRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef<HTMLDivElement>(null);
  const favoritesRef = useRef<HTMLDivElement>(null);
  const [avatar, setAvatar] = useState<string | null>(null);

  // Profile photo for the signed-in chip; refreshed when the profile page changes it.
  useEffect(() => {
    if (!session) {
      setAvatar(null);
      return;
    }
    let cancelled = false;
    fetchProfile()
      .then((res) => {
        if (!cancelled) setAvatar(res.profile.avatar);
      })
      .catch((err) => {
        // An expired or revoked token: sign out locally so the UI does not claim a session.
        if (!cancelled && err instanceof ApiError && err.status === 401) clearSession();
      });
    const onProfile = (e: Event) => setAvatar((e as CustomEvent).detail?.avatar ?? null);
    window.addEventListener("playerstats:profile-updated", onProfile);
    return () => {
      cancelled = true;
      window.removeEventListener("playerstats:profile-updated", onProfile);
    };
  }, [session?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setFavorites(loadFavorites());
    setSession(loadSession());

    const syncFavorites = () => setFavorites(loadFavorites());
    const syncAuth = () => setSession(loadSession());

    window.addEventListener("playerstats:favorites-updated", syncFavorites);
    window.addEventListener("playerstats:auth-updated", syncAuth);
    window.addEventListener("storage", syncFavorites);
    window.addEventListener("storage", syncAuth);

    fetchLiveNews()
      .then((items) => {
        if (Array.isArray(items) && items.length > 0) {
          setNewsItems(items);
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener("playerstats:favorites-updated", syncFavorites);
      window.removeEventListener("playerstats:auth-updated", syncAuth);
      window.removeEventListener("storage", syncFavorites);
      window.removeEventListener("storage", syncAuth);
    };
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (leaguesRef.current && !leaguesRef.current.contains(e.target as Node)) {
        setLeaguesOpen(false);
      }
      if (propsRef.current && !propsRef.current.contains(e.target as Node)) {
        setPropsOpen(false);
      }
      if (favoritesRef.current && !favoritesRef.current.contains(e.target as Node)) {
        setFavoritesOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchModalOpen(true);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    setLeaguesOpen(false);
    setPropsOpen(false);
    setFavoritesOpen(false);
  }, [pathname]);

  const isFixturesActive = pathname === "/" || pathname === "/fixtures";
  const isInPlayActive = pathname === "/inplay-fouls";
  const isLeaguesActive = pathname.startsWith("/league");
  const isPropsActive =
    pathname === "/leaderboards" ||
    pathname === "/match-predictor" ||
    pathname === "/comparison" ||
    pathname === "/opposition";
  const isTransferActive = pathname === "/transfer-predictor";
  const isRefereesActive = pathname === "/referees";
  const isScoutingActive = pathname === "/scouting-studio";
  const isSimulationActive = pathname === "/simulation";
  const isDugoutActive = pathname === "/dugout";
  const isAuthPage = pathname === "/auth" || pathname === "/login";

  if (isAuthPage) return null;

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-50 flex flex-col">
        {/* ── 1. Top 36px Microcopy Announcement Bar ── */}
        <div className="h-[36px] bg-primary text-on-primary px-margin-desktop flex items-center justify-between border-b border-outline/20">
          <div className="flex items-center gap-space-sm min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-secondary-container animate-pulse shrink-0" />
            <span className="font-label-xs text-label-xs uppercase tracking-wider text-surface-bright truncate">
              STATIONARY &amp; IN-PLAY STATS CENTRE — ENTERPRISE AI ANALYTICS
            </span>
          </div>
          <div className="flex items-center gap-space-md shrink-0">
            <span className="hidden sm:inline font-label-xs text-label-xs text-outline-variant">
              FEED_PROTOCOL: V2.6-SSE
            </span>
            <Link
              href="/inplay-fouls"
              className="font-label-xs text-label-xs text-surface-bright hover:text-secondary-fixed underline transition-colors"
            >
              Live Webhook Feed →
            </Link>
          </div>
        </div>

        {/* ── 2. Main 64px Navigation Header ── */}
        <div className="h-[64px] bg-surface-container-lowest px-margin-desktop flex items-center justify-between border-b border-outline-variant">
          {/* Left Brand and Nav Links */}
          <div className="flex items-center gap-space-lg">
            {/* Brand Logo */}
            <Link href="/" className="flex items-center gap-space-xs group shrink-0">
              <div className="w-7 h-7 bg-primary text-on-primary flex items-center justify-center rounded font-headline-sm text-headline-sm font-semibold select-none group-hover:bg-primary-container transition-colors">
                C
              </div>
              <span className="font-headline-md text-headline-md tracking-tight text-on-surface">
                PlayerStats
              </span>
              <span className="hidden sm:inline font-label-xs text-label-xs px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant font-mono">
                V2.6
              </span>
            </Link>

            {/* Desktop Navigation Links */}
            <nav className="hidden xl:flex items-center gap-space-md h-[64px]">
              {/* Fixtures */}
              <Link
                href="/"
                className={`transition-colors uppercase tracking-wide h-full flex items-center font-label-lg text-label-lg ${
                  isFixturesActive
                    ? "text-primary font-semibold border-b-2 border-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Fixtures
              </Link>

              {/* In-Play */}
              <Link
                href="/inplay-fouls"
                className={`transition-colors uppercase tracking-wide flex items-center gap-1.5 h-full font-label-lg text-label-lg ${
                  isInPlayActive
                    ? "text-primary font-semibold border-b-2 border-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span>In-Play</span>
                <span className="px-1.5 py-0.2 rounded-full bg-secondary-container text-on-secondary font-label-xs text-label-xs font-bold leading-none">
                  6
                </span>
              </Link>

              {/* Leagues Dropdown */}
              <div className="relative h-full flex items-center" ref={leaguesRef}>
                <button
                  type="button"
                  onClick={() => {
                    setLeaguesOpen(!leaguesOpen);
                    setPropsOpen(false);
                  }}
                  className={`transition-colors uppercase tracking-wide flex items-center gap-1 font-label-lg text-label-lg ${
                    isLeaguesActive || leaguesOpen
                      ? "text-primary font-semibold"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  <span>Leagues</span>
                  <span className="material-symbols-outlined text-[16px]">expand_more</span>
                </button>

                {leaguesOpen && (
                  <div className="absolute top-full left-0 mt-1 w-64 rounded bg-surface-container-lowest border border-outline-variant shadow-lg py-2 z-50 animate-slide-up">
                    <div className="px-3 py-1 font-label-xs text-label-xs uppercase tracking-wider text-outline border-b border-outline-variant">
                      Top Competitions
                    </div>
                    <div className="max-h-72 overflow-y-auto py-1">
                      {GLOBAL_LEAGUES.map((l) => (
                        <Link
                          key={l.slug}
                          href={`/league/${l.slug}`}
                          onClick={() => setLeaguesOpen(false)}
                          className="flex items-center justify-between px-3 py-2 hover:bg-surface-container-low transition-colors text-xs font-medium text-on-surface"
                        >
                          <div className="flex items-center gap-2">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={getLeagueLogo(l.slug)}
                              alt=""
                              className="w-4 h-4 object-contain"
                              onError={(e) => {
                                const fallback = getLeagueFallbackLogo(l.slug);
                                if (fallback && e.currentTarget.src !== fallback) {
                                  e.currentTarget.src = fallback;
                                }
                              }}
                            />
                            <span>{l.name}</span>
                          </div>
                          <span className="font-label-xs text-[10px] text-outline uppercase">
                            {l.countryTag}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Props & Analytics Suite Dropdown */}
              <div className="relative h-full flex items-center" ref={propsRef}>
                <button
                  type="button"
                  onClick={() => {
                    setPropsOpen(!propsOpen);
                    setLeaguesOpen(false);
                  }}
                  className={`transition-colors uppercase tracking-wide flex items-center gap-1 font-label-lg text-label-lg ${
                    isPropsActive || propsOpen
                      ? "text-primary font-semibold border-b-2 border-primary h-full"
                      : "text-on-surface-variant hover:text-on-surface"
                  }`}
                >
                  <span>Props Finder</span>
                  <span className="material-symbols-outlined text-[16px]">expand_more</span>
                </button>

                {propsOpen && (
                  <div className="absolute top-full left-0 mt-1 w-64 rounded bg-surface-container-lowest border border-outline-variant shadow-lg py-2 z-50 animate-slide-up">
                    <div className="px-3 py-1 font-label-xs text-label-xs uppercase tracking-wider text-outline border-b border-outline-variant">
                      Analytics &amp; Prop Suites
                    </div>
                    <div className="py-1">
                      {ANALYTICS_ROUTES.map((item) => (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setPropsOpen(false)}
                          className="flex items-center justify-between px-3 py-2 hover:bg-surface-container-low transition-colors text-xs font-medium text-on-surface"
                        >
                          <span>{item.label}</span>
                          <span className="font-mono text-[9px] px-1.5 py-0.5 rounded bg-surface-container text-secondary font-bold">
                            {item.tag}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Referees */}
              <Link
                href="/referees"
                className={`transition-colors uppercase tracking-wide h-full flex items-center font-label-lg text-label-lg ${
                  isRefereesActive
                    ? "text-primary font-semibold border-b-2 border-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Referees
              </Link>

              {/* Dugout */}
              <Link
                href="/dugout"
                className={`transition-colors uppercase tracking-wide h-full flex items-center font-label-lg text-label-lg ${
                  isDugoutActive
                    ? "text-primary font-semibold border-b-2 border-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Dugout
              </Link>

              {/* Scouting */}
              <Link
                href="/scouting-studio"
                className={`transition-colors uppercase tracking-wide h-full flex items-center font-label-lg text-label-lg ${
                  isScoutingActive
                    ? "text-primary font-semibold border-b-2 border-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Scouting
              </Link>

              {/* Simulation */}
              <Link
                href="/simulation"
                className={`transition-colors uppercase tracking-wide h-full flex items-center font-label-lg text-label-lg ${
                  isSimulationActive
                    ? "text-primary font-semibold border-b-2 border-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Simulation
              </Link>

              {/* Transfer Predictor */}
              <Link
                href="/transfer-predictor"
                className={`transition-colors uppercase tracking-wide h-full flex items-center font-label-lg text-label-lg ${
                  isTransferActive
                    ? "text-primary font-semibold border-b-2 border-primary"
                    : "text-on-surface-variant hover:text-on-surface"
                }`}
              >
                Transfer Predictor
              </Link>
            </nav>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-space-sm">
            {/* Star Favorites */}
            <div className="relative" ref={favoritesRef}>
              <button
                type="button"
                onClick={() => setFavoritesOpen(!favoritesOpen)}
                className="relative w-9 h-9 rounded flex items-center justify-center text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-colors"
                title="Starred Favorites"
              >
                <span className="material-symbols-outlined text-[20px]">star</span>
                {favorites.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-secondary-container text-on-secondary text-[9px] font-mono font-bold flex items-center justify-center">
                    {favorites.length}
                  </span>
                )}
              </button>
              {favoritesOpen && (
                <div className="absolute right-0 mt-2 w-72 rounded bg-surface-container-lowest border border-outline-variant shadow-lg p-3 z-50 animate-slide-up">
                  <div className="flex items-center justify-between font-label-xs text-label-xs uppercase tracking-wider text-outline pb-2 border-b border-outline-variant">
                    <span>Starred Teams &amp; Players</span>
                    <span className="font-mono text-secondary font-bold">{favorites.length}</span>
                  </div>
                  {favorites.length === 0 ? (
                    <div className="text-xs text-on-surface-variant py-4 text-center">
                      No starred entities yet. Search or browse clubs &amp; players to pin favorites.
                    </div>
                  ) : (
                    <div className="divide-y divide-outline-variant max-h-64 overflow-y-auto mt-1">
                      {favorites.map((fav) => (
                        <div
                          key={fav.id}
                          className="py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <Link
                            href={fav.href}
                            onClick={() => setFavoritesOpen(false)}
                            className="min-w-0 flex-1 hover:text-secondary transition-colors"
                          >
                            <div className="font-semibold text-on-surface truncate">{fav.name}</div>
                            <div className="text-[10px] font-mono text-outline truncate">
                              {fav.subtitle}
                            </div>
                          </Link>
                          <button
                            type="button"
                            onClick={() => setFavorites(toggleFavorite(fav))}
                            className="p-1 text-outline hover:text-secondary transition-colors"
                            title="Remove favorite"
                          >
                            <span className="material-symbols-outlined text-[15px]">close</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {session && <NotificationBell key={session.email} />}

            {/* Global Search Button */}
            <button
              type="button"
              onClick={() => setSearchModalOpen(true)}
              className="flex items-center gap-space-sm px-space-sm py-1 rounded bg-surface-container-low border border-outline-variant text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">search</span>
              <span className="hidden sm:inline font-label-sm text-label-sm">Search</span>
              <kbd className="hidden md:inline px-1 py-0.5 rounded bg-surface-container-lowest border border-outline-variant font-label-xs text-label-xs text-outline">
                Ctrl+K
              </kbd>
            </button>

            {/* Sign In / Active Session Controls */}
            {session ? (
              <div className="flex items-center gap-1.5">
                <Link
                  href="/profile"
                  className="flex items-center gap-1.5 pl-1 pr-1 sm:pr-2.5 py-1 rounded-full sm:rounded bg-[#edfce9] border border-[#003c33]/20 text-[#003c33] font-mono text-xs font-bold hover:opacity-90 transition-opacity"
                  title={`Your profile (${session.email})`}
                  aria-label="Your profile"
                >
                  {avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={avatar} alt="" className="w-6 h-6 rounded-full object-cover" />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#003c33] text-white text-[10px] flex items-center justify-center">
                      {(session.name || session.email).trim().charAt(0).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden sm:inline max-w-[100px] truncate">{session.name}</span>
                </Link>
                <button
                  type="button"
                  onClick={() => clearSession()}
                  className="w-8 h-8 rounded-full bg-primary flex items-center justify-center hover:opacity-90 transition-opacity"
                  title="Sign out analyst session"
                >
                  <span className="material-symbols-outlined text-on-primary text-[16px]">
                    logout
                  </span>
                </button>
              </div>
            ) : (
              <>
                <Link
                  href="/auth"
                  className="hidden sm:inline-flex px-space-md py-1.5 rounded bg-primary text-on-primary hover:bg-primary-container hover:text-on-primary-container font-label-lg text-label-lg transition-colors font-semibold"
                >
                  Sign In
                </Link>

                <Link
                  href="/auth"
                  className="w-8 h-8 rounded-full bg-primary flex items-center justify-center hover:opacity-90 transition-opacity"
                  title="Analyst Sign In"
                >
                  <span className="material-symbols-outlined text-on-primary text-[18px]">
                    person
                  </span>
                </Link>
              </>
            )}

            {/* Mobile Hamburger Drawer Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="xl:hidden w-9 h-9 rounded border border-outline-variant flex items-center justify-center text-on-surface hover:bg-surface-container-low transition-colors"
              aria-label="Toggle Navigation Menu"
            >
              <span className="material-symbols-outlined text-[20px]">
                {mobileMenuOpen ? "close" : "menu"}
              </span>
            </button>
          </div>
        </div>

        {/* ── Mobile Navigation Drawer ── */}
        {mobileMenuOpen && (
          <div className="xl:hidden bg-surface-container-lowest border-b border-outline-variant shadow-lg px-4 py-3 max-h-[70vh] overflow-y-auto space-y-2">
            <div className="grid grid-cols-2 gap-2 font-label-sm text-xs">
              <Link href="/" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                Fixtures &amp; Hub
              </Link>
              {session && (
                <Link href="/profile" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                  My Profile
                </Link>
              )}
              <Link href="/inplay-fouls" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                In-Play Fouls (6)
              </Link>
              <Link href="/leaderboards" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                Leaderboards
              </Link>
              <Link href="/match-predictor" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                Match Predictor
              </Link>
              <Link href="/transfer-predictor" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                Transfer Predictor
              </Link>
              <Link href="/scouting-studio" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                Scouting Studio
              </Link>
              <Link href="/comparison" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                1v1 Comparison
              </Link>
              <Link href="/opposition" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                Opposition Heatmap
              </Link>
              <Link href="/referees" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                Referees Dial
              </Link>
              <Link href="/dugout" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                Dugout View
              </Link>
              <Link href="/simulation" className="p-2 rounded bg-surface-container-low font-semibold text-on-surface">
                Substitution Sim
              </Link>
              <Link href="/auth" className="p-2 rounded bg-primary text-on-primary font-semibold text-center">
                {session ? `Signed in (${session.name})` : "Analyst Sign In"}
              </Link>
            </div>
            <div className="pt-2 border-t border-outline-variant">
              <div className="text-[10px] font-mono uppercase text-outline mb-1.5">Top Leagues</div>
              <div className="flex flex-wrap gap-1.5">
                {GLOBAL_LEAGUES.slice(0, 6).map((l) => (
                  <Link
                    key={l.slug}
                    href={`/league/${l.slug}`}
                    className="px-2 py-1 rounded bg-surface-container text-[11px] font-medium text-on-surface"
                  >
                    {l.name}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── 3. Marquee News Ribbon (40px) ── */}
        <div className="h-[40px] bg-surface-container-lowest px-margin-desktop flex items-center border-b border-outline-variant overflow-hidden">
          <div className="flex items-center gap-space-sm pr-space-md border-r border-outline-variant shrink-0 bg-surface-container-lowest z-10">
            <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary font-label-xs text-label-xs uppercase tracking-wider font-semibold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-on-secondary animate-ping" />
              LIVE NEWS
            </span>
          </div>

          <div className="relative flex-1 overflow-hidden">
            <div className="animate-marquee flex items-center gap-space-xl font-label-sm text-label-sm">
              {[...newsItems, ...newsItems].map((item, idx) => (
                <button
                  key={`${item.id || idx}-${idx}`}
                  type="button"
                  onClick={() => setSelectedNews(item)}
                  className="flex items-center gap-space-xs hover:text-secondary transition-colors cursor-pointer text-left shrink-0"
                  title="Click to read headline breakdown"
                >
                  <span className="px-1.5 py-0.5 rounded bg-surface-container-high text-secondary font-bold text-label-xs">
                    [{(item.category || "NEWS").toUpperCase()}]
                  </span>
                  <span className="font-semibold text-on-surface hover:text-secondary">
                    {item.headline}
                  </span>
                  <span className="text-outline-variant font-label-xs">
                    • {item.timestamp || item.date || "Live"}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </header>

      {/* Global Search Modal */}
      <GlobalSearchModal
        open={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
      />

      {/* Auth Modal */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
      />

      {/* Live News Detail Modal */}
      <NewsDetailModal
        news={selectedNews}
        onClose={() => setSelectedNews(null)}
      />
    </>
  );
}
