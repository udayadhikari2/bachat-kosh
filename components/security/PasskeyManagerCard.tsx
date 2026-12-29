"use client";

import { useCallback, useEffect, useState } from "react";
import toast from "react-hot-toast";
import { startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, Plus, Trash2, Loader2, Smartphone, ShieldCheck } from "lucide-react";

interface PasskeyItem {
  _id: string;
  deviceName: string;
  deviceType?: string;
  backedUp?: boolean;
  lastUsedAt?: string;
  createdAt: string;
}

function detectDefaultDeviceName(): string {
  if (typeof navigator === "undefined") return "This Device";
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "Android Fingerprint";
  if (/iPhone|iPad/i.test(ua)) return "iPhone / iPad Face ID";
  if (/Windows/i.test(ua)) return "Windows Hello";
  if (/Mac/i.test(ua)) return "Mac Touch ID";
  return "Browser Passkey";
}

export default function PasskeyManagerCard({ isMinor }: { isMinor?: boolean }) {
  const [supported, setSupported] = useState(false);
  const [credentials, setCredentials] = useState<PasskeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [registering, setRegistering] = useState(false);
  const [deviceName, setDeviceName] = useState("");

  const fetchCredentials = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/passkey/credentials");
      const data = await res.json();
      if (res.ok && data.success) {
        setCredentials(data.data || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined") {
      setSupported(true);
      setDeviceName(detectDefaultDeviceName());
    }
    if (!isMinor) {
      fetchCredentials();
    } else {
      setLoading(false);
    }
  }, [fetchCredentials, isMinor]);

  if (isMinor) return null;

  const handleRegister = async () => {
    setRegistering(true);
    try {
      const optRes = await fetch("/api/auth/passkey/register-options", { method: "POST" });
      const optData = await optRes.json();
      if (!optRes.ok || !optData.success) {
        toast.error(optData.error || "Could not start biometric registration.");
        return;
      }

      const attestation = await startRegistration({ optionsJSON: optData.options });

      const verRes = await fetch("/api/auth/passkey/verify-register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          response: attestation,
          deviceName: deviceName.trim() || detectDefaultDeviceName(),
        }),
      });
      const verData = await verRes.json();
      if (!verRes.ok || !verData.success) {
        toast.error(verData.error || "Biometric passkey verification failed.");
        return;
      }
      toast.success("Fingerprint / Passkey enabled for this device!");
      fetchCredentials();
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError") {
        toast.error("Biometric prompt cancelled or timed out.");
      } else if (name === "InvalidStateError") {
        toast.error("This device already has a registered passkey for your account.");
      } else {
        toast.error(err instanceof Error ? err.message : "Could not register biometric login.");
      }
    } finally {
      setRegistering(false);
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/auth/passkey/credentials?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      toast.error(data.error || "Failed to remove passkey.");
      return;
    }
    toast.success("Biometric device removed.");
    fetchCredentials();
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Fingerprint className="w-4 h-4 text-emerald-600" />
            Fingerprint / Biometric Passkey Login (PWA)
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Sign in with 1 tap using Android Fingerprint, iPhone Face ID / Touch ID, or Windows
            Hello. Sessions stay active for 24 hours.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
          <ShieldCheck className="w-3.5 h-3.5" />
          WebAuthn FIDO2
        </span>
      </div>

      {!supported ? (
        <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-xl p-3">
          This browser/device does not support WebAuthn biometric passkeys (requires HTTPS or
          localhost on a modern browser).
        </p>
      ) : (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            placeholder="Device label (e.g., My Android Phone)"
            className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
          />
          <button
            type="button"
            onClick={handleRegister}
            disabled={registering}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            {registering ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5" />
            )}
            Enable Biometric on This Device
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-xs text-slate-400 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading registered devices...
        </div>
      ) : credentials.length > 0 ? (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Registered Biometric Devices ({credentials.length})
          </p>
          {credentials.map((c) => (
            <div
              key={c._id}
              className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Smartphone className="w-4 h-4 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {c.deviceName}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Added {new Date(c.createdAt).toLocaleDateString()}
                    {c.lastUsedAt
                      ? ` • Last used ${new Date(c.lastUsedAt).toLocaleDateString()}`
                      : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleDelete(c._id)}
                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                title="Revoke device passkey"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-500">
          No fingerprint/passkey devices registered yet. Add this device above for 1-tap PWA login.
        </p>
      )}
    </div>
  );
}
