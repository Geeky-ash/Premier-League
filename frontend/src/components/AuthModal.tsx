"use client";

import React from "react";
import Link from "next/link";
import AuthForm from "@/components/AuthForm";

interface Props {
  open: boolean;
  initialTab?: "signin" | "register";
  onClose: () => void;
}

export default function AuthModal({ open, initialTab = "signin", onClose }: Props) {
  if (!open) return null;

  const handleAuthenticated = () => {
    setTimeout(onClose, 900);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#17171c]/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] bg-white border border-[#d9d9dd] rounded-[22px] p-8 sm:p-9 relative z-10 shadow-2xl animate-slide-up text-[#212121]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute top-5 right-5 text-[#75758a] hover:text-[#17171c] transition-colors p-1"
          title="Close Modal"
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>

        <div className="flex items-center space-x-2 mb-4">
          <span className="inline-block w-2 h-2 rounded-full bg-[#ff7759] animate-pulse" />
          <span className="font-mono text-[12px] uppercase font-bold text-[#ff7759] tracking-[0.28px]">
            ANALYST ACCESS // MATCHDAY INTELLIGENCE
          </span>
        </div>

        <div className="mb-6">
          <h2 className="font-display font-bold text-[28px] sm:text-[32px] leading-tight text-[#17171c] tracking-[-0.32px]">
            Sign in to PlayerStats
          </h2>
          <p className="text-[14px] leading-relaxed text-[#616161] mt-2">
            Sync starred clubs and players and set up in-play foul alerts.
          </p>
        </div>

        <AuthForm
          initialMode={initialTab === "register" ? "signup" : "signin"}
          onAuthenticated={handleAuthenticated}
        />

        <div className="mt-6 pt-4 border-t border-[#d9d9dd] text-center">
          <Link
            href="/auth"
            onClick={onClose}
            className="text-[12px] text-[#1863dc] hover:underline font-mono"
          >
            Open Dedicated Sign In Terminal ↗
          </Link>
        </div>
      </div>
    </div>
  );
}
