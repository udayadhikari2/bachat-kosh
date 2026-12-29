"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Wallet,
  HandCoins,
  Landmark,
  FileBarChart,
  Users,
  Plus,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { formatRs } from "@/components/ui/Primitives";
import { LoanRenewalCountdown } from "@/components/ui/LoanRenewalCountdown";
import { formatNepaliDate } from "@/lib/domain/nepali-date";

export default function MemberDashboardSlides({
  stats,
  orgStats,
  activeLoan,
  activeLoanStats,
  unpaidCount,
  currentMonthStr,
  onOpenDeposit,
  onOpenLoan360,
}: {
  stats: any;
  orgStats: any;
  activeLoan: any;
  activeLoanStats: any;
  unpaidCount: number;
  currentMonthStr: string;
  onOpenDeposit: () => void;
  onOpenLoan360?: (loanId: string) => void;
}) {
  const [slide, setSlide] = useState(0);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);

  const totalSlides = 4;
  const goPrev = () => setSlide((s) => (s === 0 ? totalSlides - 1 : s - 1));
  const goNext = () => setSlide((s) => (s === totalSlides - 1 ? 0 : s + 1));

  const slideLabels = ["My Equity", "Loan & Timer", "Coop Fund", "Quick Hub"];

  const cashRatio =
    (orgStats?.totalCollection || 0) > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(((orgStats?.closingBalance || 0) / (orgStats?.totalCollection || 1)) * 100)
          )
        )
      : 0;

  return (
    <div
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden"
      onTouchStart={(e) => setTouchStartX(e.touches[0]?.clientX ?? null)}
      onTouchEnd={(e) => {
        if (touchStartX === null) return;
        const delta = (e.changedTouches[0]?.clientX ?? touchStartX) - touchStartX;
        if (delta > 45) goPrev();
        else if (delta < -45) goNext();
        setTouchStartX(null);
      }}
    >
      {/* Compact Slide Tab Strip & Controls */}
      <div className="px-3 sm:px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {slideLabels.map((lbl, idx) => (
            <button
              key={lbl}
              type="button"
              onClick={() => setSlide(idx)}
              className={`px-2.5 py-1 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                slide === idx
                  ? "bg-emerald-600 text-white shadow-2xs"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800"
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous slide"
            className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Next slide"
            className="p-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Active Slide Content */}
      <div className="p-4 sm:p-5 min-h-[154px] flex flex-col justify-between">
        {slide === 0 && (
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold uppercase tracking-wider">
                <Wallet className="w-3.5 h-3.5" />
                My Savings &amp; Share Equity ({currentMonthStr})
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  unpaidCount > 0
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                    : "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                }`}
              >
                {unpaidCount > 0 ? `${unpaidCount} mo due` : "All paid"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
              <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <p className="text-[10px] sm:text-xs text-slate-500">Total Savings</p>
                <p className="text-base sm:text-xl font-extrabold tabular-nums text-slate-900 dark:text-white mt-0.5 break-words">
                  {formatRs(stats?.totalDeposits)}
                </p>
              </div>
              <div className="p-2.5 sm:p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <p className="text-[10px] sm:text-xs text-slate-500">Advance Wallet</p>
                <p className="text-base sm:text-xl font-extrabold tabular-nums text-indigo-600 dark:text-indigo-400 mt-0.5 break-words">
                  {formatRs(stats?.currentAdvanceBalance)}
                </p>
              </div>
              <div className="p-2.5 sm:p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/25">
                <p className="text-[10px] sm:text-xs text-emerald-700 dark:text-emerald-300">
                  Share NAV
                </p>
                <p className="text-base sm:text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300 mt-0.5 break-words">
                  {formatRs(orgStats?.perMemberNetAssets)}
                </p>
              </div>
            </div>
          </div>
        )}

        {slide === 1 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-blue-700 dark:text-blue-400 text-[11px] font-bold uppercase tracking-wider">
                <HandCoins className="w-3.5 h-3.5" />
                Loan &amp; Renewal Countdown
              </div>
              {activeLoan?.dueDate && (
                <LoanRenewalCountdown
                  dueDate={activeLoan.dueDate}
                  renewalCount={activeLoanStats?.renewalCount || 0}
                  variant="compact"
                />
              )}
            </div>

            {activeLoan && activeLoanStats ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <p className="text-[10px] sm:text-xs text-slate-500 truncate">Principal Left</p>
                    <p className="text-sm sm:text-lg font-extrabold tabular-nums text-slate-900 dark:text-white truncate">
                      {formatRs(activeLoanStats.principalOutstanding)}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/80 dark:border-emerald-500/25">
                    <p className="text-[10px] sm:text-xs text-emerald-700 dark:text-emerald-300 truncate">
                      Payoff Today
                    </p>
                    <p className="text-sm sm:text-lg font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300 truncate">
                      {formatRs(activeLoanStats.outstandingAmount)}
                    </p>
                  </div>
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                    <p className="text-[10px] sm:text-xs text-slate-500 truncate">Renewal Due</p>
                    <p
                      className={`text-xs sm:text-sm font-bold mt-0.5 truncate ${
                        activeLoanStats.isOverdue
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-slate-900 dark:text-white"
                      }`}
                    >
                      {formatNepaliDate(activeLoan.dueDate)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        activeLoanStats.isOverdue ? "bg-rose-500" : "bg-blue-500"
                      }`}
                      style={{ width: `${activeLoanStats.termProgressPercent}%` }}
                    />
                  </div>
                  {onOpenLoan360 && (
                    <button
                      type="button"
                      onClick={() => onOpenLoan360(activeLoan._id)}
                      className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0 cursor-pointer"
                    >
                      360° Dossier &rarr;
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="w-7 h-7 text-emerald-500 shrink-0" />
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Debt-Free Account
                    </p>
                    <p className="text-xs text-slate-500">
                      No active loan dues. Apply anytime from the Loans tab.
                    </p>
                  </div>
                </div>
                <Link
                  href="/dashboard?tab=loans"
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                >
                  My Loans
                </Link>
              </div>
            )}
          </div>
        )}

        {slide === 2 && (
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-indigo-700 dark:text-indigo-400 text-[11px] font-bold uppercase tracking-wider">
              <Landmark className="w-3.5 h-3.5" />
              Cooperative Fund Transparency
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-4">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <p className="text-[10px] sm:text-xs text-slate-500">Total Fund</p>
                <p className="text-base sm:text-lg font-extrabold tabular-nums text-slate-900 dark:text-white mt-0.5 break-words">
                  {formatRs(orgStats?.totalCollection)}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <p className="text-[10px] sm:text-xs text-slate-500">Bank Cash</p>
                <p className="text-base sm:text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5 break-words">
                  {formatRs(orgStats?.closingBalance)}
                </p>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <p className="text-[10px] sm:text-xs text-slate-500">Liquidity</p>
                <p className="text-base sm:text-lg font-extrabold tabular-nums text-blue-600 dark:text-blue-400 mt-0.5">
                  {cashRatio}%
                </p>
              </div>
            </div>
            <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${cashRatio}%` }}
              />
            </div>
          </div>
        )}

        {slide === 3 && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              Quick Member Hub
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={onOpenDeposit}
                className="p-2.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 text-left hover:bg-emerald-100 dark:hover:bg-emerald-500/20 cursor-pointer"
              >
                <Plus className="w-4 h-4 text-emerald-600 mb-1" />
                <p className="text-xs font-bold text-slate-900 dark:text-white">Upload Deposit</p>
                <p className="text-[10px] text-slate-500">Bundle family slips</p>
              </button>
              <Link
                href="/dashboard?tab=reports"
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-400"
              >
                <FileBarChart className="w-4 h-4 text-blue-600 mb-1" />
                <p className="text-xs font-bold text-slate-900 dark:text-white">Audited PDF</p>
                <p className="text-[10px] text-slate-500">Published reports</p>
              </Link>
              <Link
                href="/dashboard?tab=loans"
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-400"
              >
                <HandCoins className="w-4 h-4 text-amber-600 mb-1" />
                <p className="text-xs font-bold text-slate-900 dark:text-white">My Loans</p>
                <p className="text-[10px] text-slate-500">Pay &amp; 360° trail</p>
              </Link>
              <Link
                href="/dashboard?tab=settings"
                className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-400"
              >
                <Users className="w-4 h-4 text-indigo-600 mb-1" />
                <p className="text-xs font-bold text-slate-900 dark:text-white">Family Links</p>
                <p className="text-[10px] text-slate-500">Mutual approval</p>
              </Link>
            </div>
          </div>
        )}

        {/* Slide Indicator Dots */}
        <div className="flex items-center justify-between pt-3">
          <span className="text-[10px] text-slate-400 sm:hidden">Swipe left / right</span>
          <div className="flex items-center gap-1.5 mx-auto sm:mx-auto">
            {slideLabels.map((lbl, idx) => (
              <button
                key={lbl}
                type="button"
                aria-label={`Go to ${lbl} slide`}
                onClick={() => setSlide(idx)}
                className={`h-1.5 rounded-full transition-all cursor-pointer ${
                  slide === idx ? "w-6 bg-emerald-600" : "w-1.5 bg-slate-300 dark:bg-slate-700"
                }`}
              />
            ))}
          </div>
          <span className="text-[10px] text-slate-400 tabular-nums sm:hidden">
            {slide + 1}/{totalSlides}
          </span>
        </div>
      </div>
    </div>
  );
}
