"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { Mail, Lock, KeyRound, Loader2, CheckCircle2, ShieldAlert } from "lucide-react";

export default function ChangeEmailCard({
  currentEmail,
  isMinor,
  onUpdated,
}: {
  currentEmail: string;
  isMinor?: boolean;
  onUpdated?: () => void;
}) {
  const { update: updateSession } = useSession();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<"request" | "verify">("request");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [syncMinors, setSyncMinors] = useState(true);
  const [remainingToday, setRemainingToday] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  if (isMinor) {
    return (
      <div className="p-4 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/60 dark:bg-indigo-500/10 text-xs text-indigo-800 dark:text-indigo-200 flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
        <span>
          Minor accounts share their Parent/Guardian email address and cannot change email directly.
          Update the Parent/Guardian account email instead.
        </span>
      </div>
    );
  }

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth/change-email/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword,
          newEmail: newEmail.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "Could not send verification OTP.");
        if (typeof data.remainingToday === "number") setRemainingToday(data.remainingToday);
        return;
      }
      setRemainingToday(typeof data.remainingToday === "number" ? data.remainingToday : null);
      toast.success(data.message || "Verification OTP sent to your new email.");
      setStep("verify");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await fetch("/api/auth/change-email/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newEmail: newEmail.trim(),
          otp: otp.trim(),
          syncMinors,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || "OTP verification failed.");
        return;
      }
      await updateSession();
      toast.success(
        data.syncedMinorsCount > 0
          ? `Email changed to ${data.email} (and synced ${data.syncedMinorsCount} minor account(s)).`
          : `Email changed to ${data.email}.`
      );
      setOpen(false);
      setStep("request");
      setCurrentPassword("");
      setNewEmail("");
      setOtp("");
      onUpdated?.();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <Mail className="w-3.5 h-3.5 text-emerald-600" />
            Login Email (Primary Username)
          </p>
          <p className="text-sm font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
            {currentEmail}
          </p>
          <p className="text-[11px] text-slate-500">
            You can change your login email while signed in using password + email OTP (max 5/day).
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            setStep("request");
          }}
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
        >
          {open ? "Cancel" : "Change Email"}
        </button>
      </div>

      {open && step === "request" && (
        <form onSubmit={handleRequestOtp} className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Current Password
              </label>
              <div className="relative">
                <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  placeholder="Verify your password"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                New Email Address
              </label>
              <div className="relative">
                <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                  placeholder="newemail@example.com"
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={syncMinors}
              onChange={(e) => setSyncMinors(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            Also update any linked minor children accounts that share my current email
          </label>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
            Send OTP to New Email
          </button>
        </form>
      )}

      {open && step === "verify" && (
        <form onSubmit={handleVerifyOtp} className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <p className="text-xs text-emerald-700 dark:text-emerald-300">
            Enter the 6-digit OTP sent to <strong>{newEmail}</strong>.
            {remainingToday !== null && ` (${remainingToday} OTP resend(s) left today)`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className="w-40 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono font-bold tracking-[0.3em] text-sm"
            />
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Confirm Email Change
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
