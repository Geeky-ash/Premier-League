"use client";

import React, { useState } from "react";
import { loginAccount, registerAccount } from "@/lib/api";
import { saveSession } from "@/lib/session";

interface Props {
  initialMode?: "signin" | "signup";
  /** Called after a session has been stored. */
  onAuthenticated: (email: string) => void;
}

const inputClass =
  "w-full h-11 px-3.5 bg-white border border-[#d9d9dd] rounded-lg text-[14px] text-[#212121] placeholder-[#75758a] focus:outline-none focus:border-[#17171c] focus:ring-1 focus:ring-[#17171c] transition-all";

/** Email + password sign-in / registration against the FastAPI auth endpoints. */
export default function AuthForm({ initialMode = "signin", onAuthenticated }: Props) {
  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const switchMode = (next: "signin" | "signup") => {
    setMode(next);
    setSubmitted(false);
    setError(null);
    setNotice(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (mode === "signup" && password.length < 8) {
      setError("Use at least 8 characters for your password.");
      return;
    }
    setSubmitting(true);
    try {
      const result =
        mode === "signin"
          ? await loginAccount({ email, password, remember: rememberMe })
          : await registerAccount({ email, password, name: fullName, remember: rememberMe });
      saveSession({ ...result.session, token: result.token, expiresAt: result.expires_at });
      setPassword("");
      setSubmitted(true);
      onAuthenticated(result.session.email);
    } catch (err: any) {
      setError(err?.message || "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="w-full bg-[#eeece7] p-1 rounded-[32px] flex items-center mb-6">
        {(["signin", "signup"] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => switchMode(m)}
            className={`flex-1 py-2 text-center text-[13px] font-medium rounded-[28px] transition-all cursor-pointer ${
              mode === m ? "bg-[#17171c] text-white shadow-sm" : "text-[#75758a] hover:text-[#17171c]"
            }`}
          >
            {m === "signin" ? "Sign In" : "Create Account"}
          </button>
        ))}
      </div>

      {notice && (
        <div className="mb-4 p-3 rounded-lg bg-[#f1f5ff] border border-[#1863dc]/30 text-[#1863dc] text-xs font-mono">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="mb-4 p-3 rounded-lg bg-[#fff1ee] border border-[#b30000]/30 text-[#b30000] text-xs font-mono">
          {error}
        </div>
      )}

      {submitted ? (
        <div className="py-8 text-center space-y-3 font-mono">
          <div className="w-12 h-12 rounded-full bg-[#edfce9] text-[#003c33] flex items-center justify-center mx-auto">
            <svg className="w-7 h-7" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h3 className="text-base font-bold text-[#17171c]">
            {mode === "signin" ? "Welcome back" : "Account created"}
          </h3>
          <p className="text-xs text-[#75758a]">Signed in as {email}.</p>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={handleSubmit}>
          {mode === "signup" && (
            <div className="space-y-1.5 animate-slide-up">
              <label htmlFor="auth-name" className="block font-mono text-[11px] font-bold uppercase tracking-wider text-[#17171c]">
                Name
              </label>
              <input
                id="auth-name"
                type="text"
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your name"
                maxLength={120}
                className={inputClass}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="auth-email" className="block font-mono text-[11px] font-bold uppercase tracking-wider text-[#17171c]">
              Email
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="auth-password" className="block font-mono text-[11px] font-bold uppercase tracking-wider text-[#17171c]">
                Password
              </label>
              {mode === "signin" && (
                <button
                  type="button"
                  onClick={() =>
                    setNotice("Password reset isn't available yet. Ask the site administrator to reset your account.")
                  }
                  className="text-[13px] font-medium text-[#1863dc] hover:underline underline-offset-2"
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="relative flex items-center">
              <input
                id="auth-password"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "signin" ? "Your password" : "At least 8 characters"}
                minLength={mode === "signup" ? 8 : undefined}
                maxLength={128}
                required
                className={`${inputClass} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 text-[#75758a] hover:text-[#17171c] p-1 focus:outline-none cursor-pointer"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  {showPassword ? (
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18"
                    />
                  ) : (
                    <>
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                      />
                    </>
                  )}
                </svg>
              </button>
            </div>
          </div>

          <div className="pt-1 flex items-center justify-between">
            <label className="flex items-center space-x-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-[#d9d9dd] text-[#17171c] focus:ring-[#17171c] accent-[#17171c] cursor-pointer"
              />
              <span className="text-[14px] text-[#212121]">Keep me signed in for 30 days</span>
            </label>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-[32px] bg-[#17171c] hover:bg-[#2b2b33] active:scale-[0.99] disabled:opacity-60 disabled:cursor-wait text-white font-medium text-[14px] flex items-center justify-center space-x-2 transition-all cursor-pointer shadow-sm"
            >
              <span>
                {submitting ? "Please wait…" : mode === "signin" ? "Sign In" : "Create Account"}
              </span>
              {!submitting && <span className="font-mono text-xs">→</span>}
            </button>
          </div>
        </form>
      )}
    </>
  );
}
