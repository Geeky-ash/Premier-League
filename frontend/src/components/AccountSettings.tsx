"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, KeyRound, Loader2, Trash2 } from "lucide-react";
import { changePassword, deleteAccount, GoalAlertMode, setGoalAlerts, UserProfile } from "@/lib/api";
import { clearSession, loadSession, saveSession } from "@/lib/session";

const inputClass =
  "w-full h-10 px-3 rounded border border-cohere-hairline bg-white text-sm focus:outline-none focus:border-cohere-primary";
const labelClass = "block text-[11px] font-mono font-bold uppercase tracking-wider text-cohere-slate mb-1";

type Note = { kind: "ok" | "error"; text: string } | null;

/** "A", "A or B", "A, B or C". */
function orList(names: string[]): string {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`;
}

function NoteLine({ note }: { note: Note }) {
  if (!note) return null;
  return (
    <p role={note.kind === "error" ? "alert" : "status"} className={`text-[13px] ${note.kind === "error" ? "text-[#b42318]" : "text-cohere-deep-green"}`}>
      {note.text}
    </p>
  );
}

function GoalAlerts({ profile, emailAvailable, onProfile }: { profile: UserProfile; emailAvailable: boolean; onProfile: (p: UserProfile) => void }) {
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("unsupported");
  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) setPermission(Notification.permission);
  }, []);

  const hasFavourites = Boolean(profile.favoriteTeam) || profile.favoritePlayers.length > 0;
  const choose = async (mode: GoalAlertMode) => {
    setSaving(true);
    setNote(null);
    try {
      onProfile((await setGoalAlerts(mode)).profile);
      setNote({ kind: "ok", text: "Saved." });
    } catch (err) {
      setNote({ kind: "error", text: err instanceof Error ? err.message : "Could not save" });
    } finally {
      setSaving(false);
    }
  };
  const options: { mode: GoalAlertMode; label: string; hint?: string; disabled?: boolean }[] = [
    { mode: "site", label: "On this site", hint: "Under the bell at the top of every page." },
    {
      mode: "email",
      label: "On this site and by email",
      hint: emailAvailable ? `Also sent to ${profile.email}.` : "Email isn't set up on this site yet.",
      disabled: !emailAvailable,
    },
    { mode: "off", label: "Off" },
  ];

  return (
    <section className="bg-white border border-cohere-hairline rounded-lg shadow-sm p-5 space-y-3">
      <h2 className="font-display font-bold text-lg text-cohere-primary inline-flex items-center gap-2">
        <Bell size={18} /> Goal alerts
      </h2>
      <p className="text-sm text-cohere-slate">
        {hasFavourites
          ? `Get told when ${orList([profile.favoriteTeam, ...profile.favoritePlayers.map((p) => p.name)].filter(Boolean) as string[])} scores in a live match.`
          : "Pick a favourite team or players above to get alerts when they score."}
      </p>
      <fieldset className="space-y-1.5" disabled={saving}>
        <legend className="sr-only">Goal alert delivery</legend>
        {options.map((o) => (
          <label key={o.mode} className={`flex items-start gap-2 text-sm ${o.disabled ? "opacity-60" : "cursor-pointer"}`}>
            <input
              type="radio"
              name="goal-alerts"
              className="mt-1"
              checked={profile.goalAlerts === o.mode}
              disabled={o.disabled}
              onChange={() => choose(o.mode)}
            />
            <span>
              <span className="font-medium text-cohere-ink">{o.label}</span>
              {o.hint && <span className="block text-[12px] text-cohere-slate">{o.hint}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {profile.goalAlerts !== "off" && permission === "default" && (
        <button
          type="button"
          onClick={async () => setPermission(await Notification.requestPermission())}
          className="text-[13px] font-semibold text-cohere-primary underline"
        >
          Also show a pop-up notification while this site is open
        </button>
      )}
      {permission === "granted" && profile.goalAlerts !== "off" && (
        <p className="text-[12px] text-cohere-slate">Pop-up notifications are on while this site is open in a tab.</p>
      )}
      <NoteLine note={note} />
    </section>
  );
}

function ChangePassword() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<Note>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next.length < 8) return setNote({ kind: "error", text: "Use at least 8 characters for the new password." });
    if (next !== confirm) return setNote({ kind: "error", text: "The new passwords don't match." });
    setSaving(true);
    setNote(null);
    try {
      const old = loadSession();
      // Keep "remember me": a remembered session lasts much longer than the 12-hour default.
      const remember = Boolean(old && old.expiresAt * 1000 - Date.now() > 13 * 3600 * 1000);
      const result = await changePassword({ current_password: current, new_password: next, remember });
      saveSession({ ...result.session, token: result.token, expiresAt: result.expires_at });
      setCurrent("");
      setNext("");
      setConfirm("");
      setNote({ kind: "ok", text: "Password changed. You've been signed out on your other devices." });
    } catch (err) {
      setNote({ kind: "error", text: err instanceof Error ? err.message : "Could not change your password" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="bg-white border border-cohere-hairline rounded-lg shadow-sm p-5">
      <h2 className="font-display font-bold text-lg text-cohere-primary inline-flex items-center gap-2 mb-3">
        <KeyRound size={18} /> Change password
      </h2>
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label htmlFor="pw-current" className={labelClass}>
            Current password
          </label>
          <input id="pw-current" type="password" required autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="pw-new" className={labelClass}>
              New password
            </label>
            <input id="pw-new" type="password" required minLength={8} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="pw-confirm" className={labelClass}>
              Confirm new password
            </label>
            <input id="pw-confirm" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={inputClass} />
          </div>
        </div>
        <NoteLine note={note} />
        <button type="submit" disabled={saving} className="px-4 py-2 rounded bg-cohere-primary text-white text-sm font-semibold disabled:opacity-60">
          {saving ? "Saving…" : "Change password"}
        </button>
      </form>
    </section>
  );
}

function DeleteAccount() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [note, setNote] = useState<Note>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleting(true);
    setNote(null);
    try {
      await deleteAccount(password);
      clearSession();
      try {
        window.localStorage.removeItem("playerstats_favorites_v1");
      } catch {
        /* storage unavailable */
      }
      router.push("/auth?deleted=1");
    } catch (err) {
      setNote({ kind: "error", text: err instanceof Error ? err.message : "Could not delete your account" });
      setDeleting(false);
    }
  };

  return (
    <section className="bg-white border border-[#f1c9c0] rounded-lg shadow-sm p-5">
      <h2 className="font-display font-bold text-lg text-[#8a2b17] inline-flex items-center gap-2">
        <Trash2 size={18} /> Delete account
      </h2>
      <p className="text-sm text-cohere-slate mt-1">
        Permanently deletes your account, profile, photo, favourites, alert rules and notifications. This can&apos;t be undone.
      </p>
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-3 px-4 py-2 rounded border border-[#d4836f] text-[#8a2b17] text-sm font-semibold">
          Delete my account…
        </button>
      ) : (
        <form onSubmit={submit} className="mt-3 space-y-3">
          <div>
            <label htmlFor="del-password" className={labelClass}>
              Your password
            </label>
            <input id="del-password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="del-confirm" className={labelClass}>
              Type DELETE to confirm
            </label>
            <input id="del-confirm" type="text" required value={typed} onChange={(e) => setTyped(e.target.value)} className={inputClass} autoComplete="off" />
          </div>
          <NoteLine note={note} />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={deleting || typed.trim() !== "DELETE" || !password}
              className="px-4 py-2 rounded bg-[#b42318] text-white text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              {deleting && <Loader2 size={14} className="animate-spin" />} Permanently delete
            </button>
            <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded border border-cohere-hairline text-sm">
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** Goal alerts, password change and account deletion, shown at the bottom of the profile page. */
export default function AccountSettings({
  profile,
  emailAvailable,
  onProfile,
}: {
  profile: UserProfile;
  emailAvailable: boolean;
  onProfile: (p: UserProfile) => void;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <GoalAlerts profile={profile} emailAvailable={emailAvailable} onProfile={onProfile} />
      <ChangePassword />
      <DeleteAccount />
    </div>
  );
}
