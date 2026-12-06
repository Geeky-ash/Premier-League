import React from "react";
import Link from "next/link";

/** The centred card used by the password reset pages, matching the sign-in page. */
export default function AuthCard({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-12 font-body text-[#212121]">
      <div className="w-full max-w-[440px] bg-white border border-[#d9d9dd] rounded-[22px] p-8 sm:p-9 shadow-sm">
        <h1 className="font-display font-bold text-[28px] leading-tight text-[#17171c] tracking-[-0.32px]">{title}</h1>
        <p className="text-[14px] leading-relaxed text-[#616161] mt-2 mb-6">{intro}</p>
        {children}
        <p className="mt-6 text-center text-[13px]">
          <Link href="/auth" className="font-medium text-[#1863dc] hover:underline underline-offset-2">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export const inputClass =
  "w-full h-11 px-3.5 rounded-lg border border-[#d9d9dd] bg-white text-[15px] text-[#17171c] focus:outline-none focus:border-[#17171c]";
export const labelClass = "block font-mono text-[11px] font-bold uppercase tracking-wider text-[#17171c] mb-1.5";
export const buttonClass =
  "w-full h-11 rounded-full bg-[#17171c] text-white text-[15px] font-semibold disabled:opacity-60 disabled:cursor-not-allowed";
