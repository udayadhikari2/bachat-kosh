"use client";

import { WifiOff, RefreshCw, Landmark } from "lucide-react";

export default function OfflinePage() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8 text-center shadow-sm space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
          <Landmark className="w-7 h-7" />
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-semibold">
          <WifiOff className="w-3.5 h-3.5" />
          No Internet Connection
        </div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          You&apos;re currently offline
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          To keep your financial balances 100% accurate and secure, Hamro Bachat requires a live
          internet connection. Reconnect to continue.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          Try Reconnecting
        </button>
      </div>
    </main>
  );
}
