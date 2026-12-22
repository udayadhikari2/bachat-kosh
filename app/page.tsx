import Link from "next/link";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import {
  ShieldCheck,
  TrendingUp,
  Users,
  Lock,
  ArrowRight,
  Landmark,
  FileSpreadsheet,
} from "lucide-react";

export default async function Home() {
  const session = await getServerSession(authOptions);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="w-full border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-950/80 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-sm">
              <Landmark className="w-5 h-5" />
            </div>
            <span className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              Hamro <span className="text-emerald-600 dark:text-emerald-400">Bachat</span>
            </span>
          </div>

          <Link
            href={session ? "/dashboard" : "/login"}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors"
          >
            {session ? "Open Dashboard" : "Sign In"}
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-6xl mx-auto px-6 py-16 md:py-24 flex flex-col items-center text-center">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-semibold mb-6">
          <ShieldCheck className="w-4 h-4" />
          Built for Nepali Mutual Funds &amp; Community Savings Groups
        </div>

        <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-slate-900 dark:text-white max-w-3xl leading-[1.1]">
          Transparent Cooperative Accounting,{" "}
          <span className="text-emerald-600 dark:text-emerald-400">Built for Speed</span>
        </h1>

        <p className="mt-5 text-base sm:text-lg text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
          Manage Bikram Sambat monthly collections, loan approvals, daily interest calculations,
          bank ledger reconciliation, and member equity from one fast, auditable workspace.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Link
            href={session ? "/dashboard" : "/login"}
            className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-base shadow-sm transition-colors"
          >
            {session ? "Go to Dashboard" : "Sign In to Portal"}
            <ArrowRight className="w-5 h-5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-16 text-left w-full">
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mb-4">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white mb-2">
              Multi-Tenant Role Security
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Strict organization isolation for Developers, Primary &amp; Secondary Admins, Loan
              Approvers, and Members.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center mb-4">
              <TrendingUp className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white mb-2">
              NPT Financial Engine
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Nepal-time BS calendar math, atomic MongoDB transactions, daily loan interest &amp;
              penalties, and O(1) monthly bank ledgers.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="w-11 h-11 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mb-4">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white mb-2">
              Member Portal &amp; Audit Reports
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Responsive self-service portal with guardian/family switching and unified PDF, Excel,
              and printable financial statements.
            </p>
          </div>
        </div>
      </main>

      <footer className="py-6 border-t border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400 flex items-center justify-center gap-2">
        <Lock className="w-3.5 h-3.5" />
        <span>Hamro Bachat Enterprise • Private Cooperative Access</span>
      </footer>
    </div>
  );
}
