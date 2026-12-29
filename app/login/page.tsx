"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { signIn, useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { startAuthentication } from "@simplewebauthn/browser";
import {
  Lock,
  Mail,
  Loader2,
  AlertCircle,
  Eye,
  EyeOff,
  Landmark,
  ArrowRight,
  Fingerprint,
  Clock,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { ThemeToggle } from "@/components/ui/ThemeToggle";

function LoginForm() {
  const { status } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [loading, setLoading] = useState(false);
  const [bioLoading, setBioLoading] = useState(false);
  const [supportsPasskey, setSupportsPasskey] = useState(false);

  // First-Login Email Activation OTP state
  const [activationStep, setActivationStep] = useState(false);
  const [activationOtp, setActivationOtp] = useState("");
  const [remainingToday, setRemainingToday] = useState<number | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionExpired = searchParams.get("expired") === "1";

  useEffect(() => {
    if (status === "authenticated") {
      router.replace("/dashboard");
    }
  }, [status, router]);

  useEffect(() => {
    if (typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined") {
      setSupportsPasskey(true);
    }
  }, []);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = setInterval(() => {
      setCooldownSec((s) => (s > 1 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSec]);

  const getSafeCallback = () => {
    const callbackUrl = searchParams.get("callbackUrl");
    return callbackUrl && callbackUrl.startsWith("/") && !callbackUrl.startsWith("//")
      ? callbackUrl
      : "/dashboard";
  };

  const requestActivationOtp = async () => {
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/activate-email/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Could not send activation OTP.");
        if (typeof data.retryAfterSeconds === "number") setCooldownSec(data.retryAfterSeconds);
        if (typeof data.remainingToday === "number") setRemainingToday(data.remainingToday);
        return false;
      }
      if (data.alreadyVerified) {
        const retrySignIn = await signIn("credentials", {
          email: email.trim(),
          password,
          redirect: false,
        });
        if (!retrySignIn?.error) {
          router.replace(getSafeCallback());
          return true;
        }
      }
      setRemainingToday(typeof data.remainingToday === "number" ? data.remainingToday : null);
      setCooldownSec(45);
      setInfo(data.message || `A 6-digit activation OTP was sent to ${email.trim()}.`);
      setActivationStep(true);
      return true;
    } catch {
      setError("Network error while sending activation OTP.");
      return false;
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setInfo("");

    try {
      const res = await signIn("credentials", {
        email: email.trim(),
        password,
        redirect: false,
      });

      if (res?.error) {
        if (res.error.includes("EMAIL_ACTIVATION_REQUIRED")) {
          // Trigger first-login email ownership OTP check
          await requestActivationOtp();
          return;
        }
        if (res.error.includes("MINOR_DIRECT_LOGIN_BLOCKED")) {
          setError(
            "Minor accounts cannot sign in directly. Please sign in to the Parent/Guardian account and switch profiles inside the portal."
          );
        } else {
          setError("Invalid email or password. Please try again.");
        }
      } else {
        router.replace(getSafeCallback());
      }
    } catch {
      setError("Unable to sign in right now. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyActivation = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/activate-email/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password,
          otp: activationOtp.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || "Invalid or expired OTP.");
        return;
      }

      // Now that email is verified & welcome email sent, complete sign-in!
      const signInRes = await signIn("credentials", {
        email: email.trim(),
        password,
        redirect: false,
      });
      if (signInRes?.error) {
        setError("Account activated! Please sign in again.");
        setActivationStep(false);
        return;
      }
      router.replace(getSafeCallback());
    } catch {
      setError("Network error while verifying OTP.");
    } finally {
      setLoading(false);
    }
  };

  const handleBiometricLogin = async () => {
    setBioLoading(true);
    setError("");
    try {
      const optRes = await fetch("/api/auth/passkey/auth-options", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() || undefined }),
      });
      const optData = await optRes.json();
      if (!optRes.ok || !optData.success) {
        setError(optData.error || "Could not start fingerprint/passkey login.");
        return;
      }

      const assertion = await startAuthentication({ optionsJSON: optData.options });

      const verRes = await fetch("/api/auth/passkey/verify-auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeKey: optData.challengeKey,
          response: assertion,
        }),
      });
      const verData = await verRes.json();
      if (!verRes.ok || !verData.success || !verData.loginToken) {
        setError(verData.error || "Biometric sign-in failed. Register your passkey in Settings first.");
        return;
      }

      const signInRes = await signIn("passkey", {
        token: verData.loginToken,
        redirect: false,
      });

      if (signInRes?.error) {
        setError("Biometric session could not be created. Please try again.");
        return;
      }

      router.replace(getSafeCallback());
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError") {
        setError("Biometric prompt was cancelled or timed out.");
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Biometric login failed. Make sure you registered a passkey on this device."
        );
      }
    } finally {
      setBioLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 dark:bg-slate-950 p-4 relative">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 rounded-2xl shadow-sm">
        <div className="text-center mb-7">
          {activationStep ? (
            <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center mx-auto mb-3 shadow-sm">
              <ShieldCheck className="w-6 h-6" />
            </div>
          ) : (
            <BrandLogo size="lg" className="mx-auto mb-3" />
          )}
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {activationStep ? (
              <>Verify &amp; Activate Account</>
            ) : (
              <>
                Hamro <span className="text-emerald-600 dark:text-emerald-400">Bachat</span>
              </>
            )}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {activationStep
              ? "First-time login requires confirming your email address via OTP"
              : "Sign in with your registered email address"}
          </p>
        </div>

        {sessionExpired && !error && !activationStep && (
          <div
            role="status"
            className="mb-5 p-3.5 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 text-sm rounded-xl flex items-start gap-2.5"
          >
            <Clock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Your 24-hour session expired for security. Please sign in again.</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-5 p-3.5 bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-sm rounded-xl flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {info && activationStep && (
          <div className="mb-5 p-3.5 bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs rounded-xl space-y-1">
            <p className="font-semibold">{info}</p>
            {remainingToday !== null && (
              <p className="opacity-85">
                OTP resends remaining today: <strong>{remainingToday}</strong> of 5
              </p>
            )}
          </div>
        )}

        {activationStep ? (
          <form onSubmit={handleVerifyActivation} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Enter 6-Digit Activation OTP sent to <strong>{email}</strong>
              </label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                maxLength={6}
                required
                autoFocus
                value={activationOtp}
                onChange={(e) => setActivationOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl py-3 px-4 text-center text-xl font-mono tracking-[0.35em] font-bold"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  Confirm Email &amp; Activate Account
                </>
              )}
            </button>

            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setActivationStep(false);
                  setActivationOtp("");
                  setError("");
                  setInfo("");
                }}
                className="text-slate-500 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                Back to Sign In
              </button>
              <button
                type="button"
                onClick={requestActivationOtp}
                disabled={loading || cooldownSec > 0 || remainingToday === 0}
                className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400 disabled:opacity-40 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {remainingToday === 0
                  ? "Daily limit reached (5/5)"
                  : cooldownSec > 0
                    ? `Resend in ${cooldownSec}s`
                    : "Resend OTP"}
              </button>
            </div>
          </form>
        ) : (
          <>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Email Address (Username)
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="username webauthn"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-4 text-slate-900 dark:text-white placeholder-slate-400 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                    placeholder="name@example.com"
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="login-password"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    Password
                  </label>
                  <Link
                    href="/forgot-password"
                    className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                  <input
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-11 text-slate-900 dark:text-white placeholder-slate-400 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
                    placeholder="Enter your password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || bioLoading}
                className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-3 rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer mt-2"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <>
                    Sign In
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            {supportsPasskey && (
              <div className="mt-4">
                <div className="relative my-4 flex items-center">
                  <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
                  <span className="px-3 text-[11px] uppercase tracking-wider font-semibold text-slate-400">
                    or quick biometric sign-in
                  </span>
                  <div className="flex-1 border-t border-slate-200 dark:border-slate-800" />
                </div>
                <button
                  type="button"
                  onClick={handleBiometricLogin}
                  disabled={bioLoading || loading}
                  className="w-full border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100 font-semibold py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2 text-sm disabled:opacity-60 cursor-pointer"
                >
                  {bioLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  ) : (
                    <Fingerprint className="w-4 h-4 text-emerald-600" />
                  )}
                  Sign in with Fingerprint / Passkey
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50 dark:bg-slate-950" />}>
      <LoginForm />
    </Suspense>
  );
}
