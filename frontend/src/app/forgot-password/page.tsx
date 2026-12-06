"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import AuthCard, { buttonClass, inputClass, labelClass } from "@/components/AuthCard";
import { requestPasswordReset } from "@/lib/api";

function ForgotPasswordForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const preset = params?.get("email");
    if (preset) setEmail(preset);
  }, [params]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const res = await requestPasswordReset(email.trim());
      setSent(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send a reset link");
    } finally {
      setSending(false);
    }
  };

  if (sent) {
    return (
      <div role="status" className="rounded-lg border border-[#cfe3d6] bg-[#f1f8f3] p-4 text-[14px] text-[#1f4d33]">
        {sent} Check your spam folder if it doesn&apos;t arrive within a few minutes.
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="reset-email" className={labelClass}>
          Email
        </label>
        <input
          id="reset-email"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className={inputClass}
          placeholder="you@example.com"
        />
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-[#b42318]">
          {error}
        </p>
      )}
      <button type="submit" disabled={sending} className={buttonClass}>
        {sending ? "Sending…" : "Email me a reset link"}
      </button>
    </form>
  );
}

export default function ForgotPasswordPage() {
  return (
    <AuthCard title="Reset your password" intro="Enter the email you signed up with and we'll send you a link to choose a new password.">
      <Suspense fallback={null}>
        <ForgotPasswordForm />
      </Suspense>
    </AuthCard>
  );
}
