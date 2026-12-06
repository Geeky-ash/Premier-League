"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AuthForm from "@/components/AuthForm";

export default function AuthPage() {
  const router = useRouter();
  const [policyModal, setPolicyModal] = useState<"terms" | "privacy" | null>(null);
  const [deleted, setDeleted] = useState(false);
  useEffect(() => setDeleted(new URLSearchParams(window.location.search).get("deleted") === "1"), []);

  const handleAuthenticated = () => {
    setTimeout(() => router.push("/"), 900);
  };

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between selection:bg-[#ff7759] selection:text-white font-body text-[#212121]">
      <header className="w-full h-16 bg-white border-b border-[#d9d9dd] px-6 lg:px-12 flex items-center justify-between shrink-0">
        <Link href="/" className="flex items-center space-x-3 group">
          <div className="w-7 h-7 bg-[#17171c] rounded-md flex items-center justify-center text-white font-display font-bold text-sm tracking-tight transition-transform group-hover:scale-105">
            C
          </div>
          <div className="flex items-center space-x-2">
            <span className="font-display font-bold text-lg text-[#17171c] tracking-tight">
              PlayerStats
            </span>
            <span className="px-1.5 py-0.5 rounded text-[11px] font-mono font-bold bg-[#eeece7] text-[#17171c] tracking-wide border border-[#dcd9d4]">
              V2.6
            </span>
          </div>
        </Link>

        <div className="flex items-center">
          <Link
            href="/"
            className="inline-flex items-center text-sm font-medium text-[#212121] hover:text-[#ff7759] transition-colors group"
          >
            <span className="mr-1.5 transition-transform group-hover:-translate-x-1">←</span>
            <span className="underline underline-offset-4 decoration-[#d9d9dd] group-hover:decoration-[#ff7759]">
              Back to Matchday Hub
            </span>
          </Link>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center px-4 py-12 relative overflow-hidden min-h-[calc(100vh-64px)]">
        <div className="absolute inset-0 pointer-events-none opacity-40 tactical-grid-bg" />

        <div className="absolute top-12 left-12 w-24 h-24 border-t border-l border-[#d9d9dd] pointer-events-none hidden md:block">
          <span className="absolute top-2 left-2 text-[10px] font-mono text-[#75758a]">
            COORD_X 0.00
          </span>
        </div>
        <div className="absolute top-12 right-12 w-24 h-24 border-t border-r border-[#d9d9dd] pointer-events-none hidden md:block">
          <span className="absolute top-2 right-2 text-[10px] font-mono text-[#75758a]">
            SYS_GATEWAY // 2026
          </span>
        </div>
        <div className="absolute bottom-12 left-12 w-24 h-24 border-b border-l border-[#d9d9dd] pointer-events-none hidden md:block">
          <span className="absolute bottom-2 left-2 text-[10px] font-mono text-[#75758a]">
            SEC_LEVEL: TIER-1
          </span>
        </div>
        <div className="absolute bottom-12 right-12 w-24 h-24 border-b border-r border-[#d9d9dd] pointer-events-none hidden md:block">
          <span className="absolute bottom-2 right-2 text-[10px] font-mono text-[#75758a]">
            PITCH_DIM 105x68M
          </span>
        </div>

        <div className="w-full max-w-[440px] bg-white border border-[#d9d9dd] rounded-[22px] p-8 sm:p-9 relative z-10 shadow-sm">
          <div className="flex items-center space-x-2 mb-4">
            <span className="inline-block w-2 h-2 rounded-full bg-[#ff7759] animate-pulse" />
            <span className="font-mono text-[12px] uppercase font-bold text-[#ff7759] tracking-[0.28px]">
              ANALYST ACCESS // MATCHDAY INTELLIGENCE
            </span>
          </div>

          <div className="mb-6">
            <h1 className="font-display font-bold text-[32px] leading-tight text-[#17171c] tracking-[-0.32px]">
              Sign in to PlayerStats
            </h1>
            <p className="text-[14px] leading-relaxed text-[#616161] mt-2">
              Sync starred clubs and players and set up in-play foul alerts.
            </p>
          </div>

          {deleted && (
            <p role="status" className="mb-5 rounded-lg border border-[#cfe3d6] bg-[#f1f8f3] p-3 text-[13px] text-[#1f4d33]">
              Your account and everything stored with it have been deleted.
            </p>
          )}
          <AuthForm onAuthenticated={handleAuthenticated} />
        </div>

        <div className="mt-8 text-center relative z-10">
          <p className="text-[12px] text-[#93939f] font-normal max-w-sm mx-auto leading-relaxed">
            By continuing, you agree to PlayerStats{" "}
            <button
              type="button"
              onClick={() => setPolicyModal("terms")}
              className="underline hover:text-[#17171c] transition-colors"
            >
              Terms of Service
            </button>{" "}
            and{" "}
            <button
              type="button"
              onClick={() => setPolicyModal("privacy")}
              className="underline hover:text-[#17171c] transition-colors"
            >
              Privacy Policy
            </button>
            .
          </p>
        </div>
      </main>

      {policyModal && (
        <div
          className="fixed inset-0 z-50 bg-[#17171c]/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPolicyModal(null)}
        >
          <div
            className="w-full max-w-sm bg-white border border-[#d9d9dd] rounded-xl p-6 shadow-xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display font-bold text-base text-[#17171c]">
              {policyModal === "terms" ? "PlayerStats Terms of Service" : "Privacy & Data Policy"}
            </h3>
            <p className="text-xs text-[#616161] leading-relaxed">
              {policyModal === "terms"
                ? "Analyst access grants non-exclusive usage of PlayerStats telemetry, ML forecasts, and referee models for club and analytical evaluation."
                : "Your account (email, name and a salted password hash), profile and your starred clubs and players are stored in this site's database. Favorites are also cached in your browser. You can delete your account and all of it at any time from your profile page. No third-party tracking is used."}
            </p>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="px-4 py-1.5 rounded-full bg-[#17171c] text-white text-xs font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
