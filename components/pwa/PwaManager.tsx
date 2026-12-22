"use client";

import { useEffect, useState } from "react";
import { Download, Share, WifiOff, X, Smartphone } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "hamro-bachat-pwa-dismissed-at";
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export function PwaManager() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    // Register safe static-only service worker
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Non-fatal in unsupported/dev private modes
      });
    }

    // Track offline state
    const updateOnline = () => setIsOffline(!navigator.onLine);
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);

    // Check if already installed in standalone mode or recently dismissed
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);

    let recentlyDismissed = false;
    try {
      const last = Number(localStorage.getItem(DISMISS_KEY) || 0);
      recentlyDismissed = last > 0 && Date.now() - last < SEVEN_DAYS_MS;
    } catch {
      // ignore
    }

    if (!isStandalone && !recentlyDismissed) {
      setDismissed(false);
      const ua = window.navigator.userAgent;
      const isIos = /iPad|iPhone|iPod/.test(ua) && !(window as unknown as { MSStream?: unknown }).MSStream;
      const isSafari = /^((?!chrome|android).)*safari/i.test(ua);
      if (isIos && isSafari) {
        setShowIosGuide(true);
      }
    }

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      if (!recentlyDismissed) setDismissed(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
    };
  }, []);

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // ignore
    }
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
      setDismissed(true);
    }
  };

  return (
    <>
      {isOffline && (
        <div
          role="status"
          className="no-print fixed top-0 left-0 right-0 z-[60] bg-amber-600 text-white text-xs font-semibold py-2 px-4 flex items-center justify-center gap-2 shadow-md"
        >
          <WifiOff className="w-3.5 h-3.5" />
          <span>You are offline — reconnect to view live balances or submit entries.</span>
        </div>
      )}

      {!dismissed && (deferredPrompt || showIosGuide) && (
        <div className="no-print fixed bottom-20 md:bottom-5 right-4 left-4 md:left-auto md:w-96 z-40 rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-white dark:bg-slate-900 shadow-xl p-4 flex items-start gap-3 animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              Install Hamro Bachat App
            </p>
            {deferredPrompt ? (
              <>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Add to your home screen for instant 1-tap access like a native app.
                </p>
                <div className="mt-2.5 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleInstall}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Install Now
                  </button>
                  <button
                    type="button"
                    onClick={handleDismiss}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Not now
                  </button>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                Tap the Safari <Share className="inline w-3.5 h-3.5 mx-0.5 text-blue-600" />{" "}
                <strong>Share</strong> button below, then select{" "}
                <strong>&ldquo;Add to Home Screen&rdquo;</strong>.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss install banner"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
}
