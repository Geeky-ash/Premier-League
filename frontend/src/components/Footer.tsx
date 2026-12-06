"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { API_BASE, fetchHealth, HealthStatus } from "@/lib/api";

type FooterModalKind = "terms" | "security" | "status" | null;

export default function Footer() {
  const pathname = usePathname();
  const [modalKind, setModalKind] = useState<FooterModalKind>(null);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);

  const isAuthPage = pathname === "/auth" || pathname === "/login";
  if (isAuthPage) return null;

  const openApiStatus = async () => {
    setModalKind("status");
    setHealthLoading(true);
    setHealthError(null);
    try {
      const res = await fetchHealth();
      setHealth(res);
    } catch {
      setHealthError("Backend API offline or unreachable on configured endpoint; client fallback active.");
    } finally {
      setHealthLoading(false);
    }
  };

  return (
    <>
      <footer className="w-full bg-surface-container-lowest border-t border-outline-variant mt-space-xl">
        <div className="w-full px-margin-desktop py-space-xl flex flex-col md:flex-row items-start justify-between gap-space-lg">
          <div className="flex flex-col gap-space-xs">
            <div className="flex items-center gap-space-xs">
              <div className="w-5 h-5 bg-primary text-on-primary flex items-center justify-center rounded font-headline-sm text-xs font-bold">
                C
              </div>
              <span className="font-headline-sm text-headline-sm text-on-surface">
                PlayerStats Enterprise
              </span>
              <span className="font-label-xs text-label-xs px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant font-mono">
                Cohere Engine 2026
              </span>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant max-w-md">
              High-fidelity football data terminal, live pitch telemetry, and AI probability indices engineered for professional front offices and analytical syndicates.
            </p>
            <div className="flex flex-wrap items-center gap-space-md pt-space-xs font-label-xs text-label-xs text-outline font-mono">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-primary-container" /> SYSTEM STATUS: OPERATIONAL
              </span>
              <span>LATENCY: 14MS</span>
              <span>FEED: OPTA / STATSBOMB TIER-1</span>
            </div>
          </div>

          <div className="flex flex-wrap items-start gap-space-xl">
            <div className="flex flex-col gap-space-xs">
              <span className="font-label-xs text-label-xs uppercase text-on-surface font-semibold">
                Analytics Core
              </span>
              <Link className="font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors" href="/match-predictor">
                Pitch Telemetry
              </Link>
              <Link className="font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors" href="/player/lamine-yamal">
                xG Vector Engine
              </Link>
              <Link className="font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors" href="/simulation">
                Monte Carlo Sims
              </Link>
            </div>
            <div className="flex flex-col gap-space-xs">
              <span className="font-label-xs text-label-xs uppercase text-on-surface font-semibold">
                Enterprise API
              </span>
              <a className="font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors" href={`${API_BASE.replace(/\/api\/v1$/, "")}/docs`} target="_blank" rel="noreferrer">
                FastAPI Gateway
              </a>
              <Link className="font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors" href="/inplay-fouls">
                Webhook Ingest
              </Link>
              <Link className="font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors" href="/referees">
                Telemetry Schema
              </Link>
            </div>
            <div className="flex flex-col gap-space-xs">
              <span className="font-label-xs text-label-xs uppercase text-on-surface font-semibold">
                Governance
              </span>
              <button
                type="button"
                onClick={openApiStatus}
                className="text-left font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors"
              >
                Enterprise SLA 99.98%
              </button>
              <button
                type="button"
                onClick={() => setModalKind("terms")}
                className="text-left font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors"
              >
                Data Privacy &amp; GDPR
              </button>
              <button
                type="button"
                onClick={() => setModalKind("security")}
                className="text-left font-body-sm text-body-sm text-on-surface-variant hover:text-primary transition-colors"
              >
                Security Compliance
              </button>
            </div>
          </div>
        </div>

        <div className="w-full px-margin-desktop py-space-sm border-t border-outline-variant flex flex-col sm:flex-row items-center justify-between gap-2 font-label-xs text-label-xs text-outline font-mono">
          <div className="flex items-center gap-space-md">
            <span>© 2026 Cohere Enterprise • PlayerStats Platform. All rights reserved.</span>
          </div>
          <div className="flex items-center gap-space-md">
            <button
              type="button"
              onClick={() => setModalKind("terms")}
              className="hover:text-on-surface cursor-pointer transition-colors"
            >
              Terms of License
            </button>
            <button
              type="button"
              onClick={() => setModalKind("security")}
              className="hover:text-on-surface cursor-pointer transition-colors"
            >
              Security Disclosure
            </button>
            <button
              type="button"
              onClick={openApiStatus}
              className="hover:text-on-surface cursor-pointer transition-colors"
            >
              API Status v2.6.4
            </button>
          </div>
        </div>
      </footer>

      {modalKind && (
        <div
          className="fixed inset-0 z-50 bg-[#17171c]/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setModalKind(null)}
        >
          <div
            className="w-full max-w-md bg-white border border-outline-variant rounded-lg p-6 shadow-2xl space-y-4 font-body text-on-surface"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-outline-variant pb-3">
              <h3 className="font-display font-bold text-lg text-primary">
                {modalKind === "terms" && "Enterprise Terms & Data Privacy"}
                {modalKind === "security" && "Security Disclosure & Compliance"}
                {modalKind === "status" && "Live API & ML Model Telemetry"}
              </h3>
              <button
                type="button"
                onClick={() => setModalKind(null)}
                className="p-1 text-outline hover:text-primary"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {modalKind === "terms" && (
              <div className="text-xs text-on-surface-variant space-y-2 leading-relaxed">
                <p>
                  PlayerStats Enterprise analytics telemetry, regularized valuation projections, and clustering coordinates are licensed for technical scouting and tactical analysis.
                </p>
                <p>
                  All browser-stored favorites and analyst preferences remain local in your browser under GDPR data-minimization rules.
                </p>
              </div>
            )}

            {modalKind === "security" && (
              <div className="text-xs text-on-surface-variant space-y-2 leading-relaxed">
                <p>
                  All inference endpoints enforce strict Pydantic v2 input schemas, bounded numerical ranges, and rate-limited external API fallbacks.
                </p>
                <p>
                  Webhook and Telegram alert integrations never expose bot tokens or SMTP credentials to client bundles.
                </p>
              </div>
            )}

            {modalKind === "status" && (
              <div className="space-y-3 font-mono text-xs">
                {healthLoading ? (
                  <div className="py-4 text-center text-secondary animate-pulse">
                    Probing FastAPI health endpoint...
                  </div>
                ) : health ? (
                  <div className="space-y-2">
                    <div className="flex justify-between p-2 rounded bg-[#edfce9] text-[#003c33] font-bold">
                      <span>API Status</span>
                      <span>{health.status.toUpperCase()} (v{health.version})</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {Object.entries(health.models_loaded).map(([k, ok]) => (
                        <div key={k} className="p-2 rounded bg-surface-container-low flex items-center justify-between">
                          <span className="text-[11px]">{k.replace("_", " ")}</span>
                          <span className={ok ? "text-[#003c33] font-bold" : "text-secondary font-bold"}>
                            {ok ? "ONLINE" : "FALLBACK"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 rounded bg-surface-container text-secondary">
                    {healthError || "Status unavailable"}
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setModalKind(null)}
                className="px-4 py-1.5 rounded bg-primary text-on-primary text-xs font-mono font-bold hover:opacity-90"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
