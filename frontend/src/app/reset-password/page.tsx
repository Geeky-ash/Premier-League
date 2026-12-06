"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import AuthCard, { buttonClass, inputClass, labelClass } from "@/components/AuthCard";
import { resetPassword } from "@/lib/api";
import { saveSession } from "@/lib/session";

function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams()?.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!token) {
    return (
      <p className="text-[14px] text-[#616161]">
        This link is missing its reset code. Open the link from the email again, or{" "}
        <Link href="/forgot-password" className="font-medium text-[#1863dc] hover:underline">
          ask for a new one
        </Link>
        .
      </p>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setSaving(true);
    setError(null);
    try {
      const result = await resetPassword(token, password);
      saveSession({ ...result.session, token: result.token, expiresAt: result.expires_at });
      router.push("/profile");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset your password");
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label htmlFor="new-password" className={labelClass}>
          New password
        </label>
        <input
          id="new-password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={inputClass}
          placeholder="At least 8 characters"
        />
      </div>
      <div>
        <label htmlFor="confirm-password" className={labelClass}>
          Confirm new password
        </label>
        <input
          id="confirm-password"
          type="password"
          required
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          className={inputClass}
        />
      </div>
      {error && (
        <p role="alert" className="text-[13px] text-[#b42318]">
          {error}{" "}
          {error.includes("link") && (
            <Link href="/forgot-password" className="font-medium text-[#1863dc] hover:underline">
              Get a new link
            </Link>
          )}
        </p>
      )}
      <button type="submit" disabled={saving} className={buttonClass}>
        {saving ? "Saving…" : "Save new password and sign in"}
      </button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthCard title="Choose a new password" intro="You'll be signed in here, and signed out everywhere else.">
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </AuthCard>
  );
}
