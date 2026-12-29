"use client";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  FileDown,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  UserMinus,
  Info,
} from "lucide-react";
import { MemberSearchPicker, type MemberOption } from "@/components/ui/MemberSearchPicker";
import { formatRs } from "@/components/ui/Primitives";
import { formatNepaliDate } from "@/lib/domain/nepali-date";
import {
  calculateMemberExitSettlement,
  type EntryNavValuationMode,
} from "@/lib/domain/ledger-math";

interface EnrichedMember extends MemberOption {
  advanceBalance?: number;
  activeLoanPayoff?: number;
  joinedMonth?: string;
  entryNavPaid?: number;
}

export default function MemberExitNavPanel({
  organization,
  monthStr,
  mode,
  activeMemberCount,
  activeMembers,
  fairMarketNetAssets,
  realizedCashNetAssets,
}: {
  organization: any;
  monthStr: string;
  mode: EntryNavValuationMode;
  activeMemberCount: number;
  activeMembers: EnrichedMember[];
  fairMarketNetAssets: number;
  realizedCashNetAssets: number;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [exitAdminFee, setExitAdminFee] = useState<number>(0);

  const selectedMember = useMemo(
    () => activeMembers.find((m) => m._id === selectedId) || null,
    [activeMembers, selectedId]
  );

  const selectedNetAssets =
    mode === "REALIZED_CASH" ? realizedCashNetAssets : fairMarketNetAssets;

  const settlement = useMemo(() => {
    return calculateMemberExitSettlement({
      netAssets: selectedNetAssets,
      activeMemberCount,
      advanceWalletBalance: selectedMember?.advanceBalance || 0,
      activeLoanPayoff: selectedMember?.activeLoanPayoff || 0,
      exitAdminFee,
    });
  }, [selectedNetAssets, activeMemberCount, selectedMember, exitAdminFee]);

  const handleDownloadExitPdf = async () => {
    if (!selectedMember) {
      toast.error("Please select a departing member first.");
      return;
    }
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");

    const doc = new jsPDF();
    const orgName = organization?.name || "Hamro Bachat Cooperative";
    const basisLabel =
      mode === "FAIR_MARKET"
        ? "Full Fair-Market NAV (Incl. Accrued Receivables)"
        : "Realized Cash-Only NAV";

    doc.setFontSize(16);
    doc.setTextColor(6, 95, 70);
    doc.text(orgName, 14, 16);

    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`OFFICIAL MEMBER EXIT / FINAL SETTLEMENT STATEMENT — ${monthStr}`, 14, 23);

    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Member: ${selectedMember.name} (#${selectedMember.accountNumber || "—"})  |  Basis: ${basisLabel}  |  Issued: ${formatNepaliDate(new Date())}`,
      14,
      29
    );

    autoTable(doc, {
      startY: 35,
      head: [["Exit Settlement Component", "Amount (NPR)"]],
      body: [
        [
          `Equal Cooperative Share Payout (Net Assets ÷ ${activeMemberCount} members)`,
          formatRs(settlement.grossShareNav),
        ],
        ["Plus: Member Advance Credit Wallet Refund", formatRs(settlement.advanceWalletBalance)],
        ["Gross Member Entitlement", formatRs(settlement.grossEntitlement)],
        [
          "Less: Active Loan Full Payoff Deduction (Principal + Interest + Fees)",
          formatRs(-settlement.activeLoanPayoff),
        ],
        ...(settlement.exitAdminFee > 0
          ? [["Less: Cooperative Exit Processing Fee", formatRs(-settlement.exitAdminFee)]]
          : []),
        settlement.amountOwedByMember > 0
          ? [
              "NET SHORTFALL OWED BY MEMBER TO COOPERATIVE",
              formatRs(settlement.amountOwedByMember),
            ]
          : ["NET FINAL CASH PAYOUT TO MEMBER", formatRs(settlement.netCashPayout)],
      ],
      headStyles: { fillColor: [15, 23, 42] },
      didParseCell: (hookData: any) => {
        if (
          hookData.section === "body" &&
          String(hookData.row.raw?.[0] || "").startsWith("NET ")
        ) {
          hookData.cell.styles.fontStyle = "bold";
          hookData.cell.styles.fillColor =
            settlement.amountOwedByMember > 0 ? [255, 241, 242] : [236, 253, 245];
          hookData.cell.styles.textColor =
            settlement.amountOwedByMember > 0 ? [159, 18, 57] : [6, 95, 70];
        }
      },
    });

    const y1 = (doc as any).lastAutoTable?.finalY || 115;
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Remaining Members Verification: ${activeMemberCount} → ${settlement.afterExit.remainingMembers} members | Post-Exit Per-Member NAV: ${formatRs(settlement.afterExit.newPerMemberNav)}`,
      14,
      y1 + 10
    );
    doc.text(
      "Note: Please settle any active loan record and deactivate the member account after payout disbursement.",
      14,
      y1 + 16
    );

    const sigY = y1 + 32;
    doc.setDrawColor(148, 163, 184);
    doc.line(14, sigY, 68, sigY);
    doc.line(82, sigY, 136, sigY);
    doc.line(150, sigY, 196, sigY);
    doc.setFontSize(7.5);
    doc.text("Treasurer / Admin", 14, sigY + 4);
    doc.text("Chairperson Approval", 82, sigY + 4);
    doc.text("Departing Member Receipt", 150, sigY + 4);

    doc.save(
      `Exit-Settlement-${selectedMember.name.replace(/\s+/g, "-")}-${monthStr.replace(/\s+/g, "-")}.pdf`
    );
    toast.success("Official Member Exit Settlement PDF downloaded.");
  };

  return (
    <div className="space-y-5">
      {/* Member Selection & Exit Fee Bar */}
      <div className="p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-6">
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase mb-1.5">
            Select Departing Member
          </label>
          <MemberSearchPicker
            members={activeMembers}
            selectedId={selectedId}
            onSelect={(m) => setSelectedId(m?._id || "")}
            onlyActiveUsers={false}
            placeholder="Search active member by name or account #..."
          />
        </div>

        <div className="md:col-span-3">
          <label
            htmlFor="exit-fee-input"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-300 uppercase mb-1.5"
          >
            Exit Processing Fee (Optional Rs.)
          </label>
          <input
            id="exit-fee-input"
            type="number"
            min={0}
            step={100}
            value={exitAdminFee}
            onChange={(e) => setExitAdminFee(Math.max(0, Number(e.target.value) || 0))}
            className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm font-semibold tabular-nums"
          />
        </div>

        <div className="md:col-span-3">
          <button
            type="button"
            disabled={!selectedMember}
            onClick={handleDownloadExitPdf}
            className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs disabled:opacity-40 cursor-pointer"
          >
            <FileDown className="w-4 h-4" />
            Download Exit Quote PDF
          </button>
        </div>
      </div>

      {/* Exit Payout Summary & Zero-Dilution Proof */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div
          className={`lg:col-span-7 p-6 rounded-2xl border shadow-xs flex flex-col justify-between gap-5 ${
            settlement.amountOwedByMember > 0
              ? "border-rose-200 dark:border-rose-500/30 bg-rose-50/40 dark:bg-rose-950/20"
              : "border-emerald-200 dark:border-emerald-500/30 bg-gradient-to-br from-emerald-50 via-white to-slate-50 dark:from-emerald-950/30 dark:via-slate-900 dark:to-slate-900"
          }`}
        >
          <div>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-slate-900 text-white dark:bg-slate-800">
                <UserMinus className="w-3.5 h-3.5" />
                {settlement.amountOwedByMember > 0
                  ? "Shortfall Owed By Member"
                  : "Final Cash Payout To Member"}
              </span>
              <span className="text-xs font-semibold text-slate-500">
                {selectedMember
                  ? `${selectedMember.name} (#${selectedMember.accountNumber || "—"})`
                  : "Showing Base Equal Share (Select a member for live loan/advance offset)"}
              </span>
            </div>

            <p
              className={`text-4xl sm:text-5xl font-extrabold tracking-tight tabular-nums mt-4 ${
                settlement.amountOwedByMember > 0
                  ? "text-rose-700 dark:text-rose-300"
                  : "text-slate-900 dark:text-white"
              }`}
            >
              {formatRs(
                settlement.amountOwedByMember > 0
                  ? settlement.amountOwedByMember
                  : settlement.netCashPayout
              )}
            </p>

            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-2">
              {settlement.amountOwedByMember > 0 ? (
                <>
                  This member&apos;s active loan payoff ({formatRs(settlement.activeLoanPayoff)})
                  exceeds their total equity &amp; advance wallet (
                  {formatRs(settlement.grossEntitlement)}). They must pay{" "}
                  <strong className="text-rose-700 dark:text-rose-300">
                    {formatRs(settlement.amountOwedByMember)}
                  </strong>{" "}
                  to clear their loan before exiting.
                </>
              ) : (
                <>
                  Equal Share NAV ({formatRs(settlement.grossShareNav)}) + Advance Wallet (
                  {formatRs(settlement.advanceWalletBalance)}) − Active Loan Payoff (
                  {formatRs(settlement.activeLoanPayoff)})
                  {settlement.exitAdminFee > 0
                    ? ` − Exit Fee (${formatRs(settlement.exitAdminFee)})`
                    : ""}{" "}
                  = <strong>{formatRs(settlement.netCashPayout)}</strong>.
                </>
              )}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-200/80 dark:border-slate-800">
            <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <p className="text-[11px] text-slate-500">Equal Share NAV</p>
              <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                {formatRs(settlement.grossShareNav)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <p className="text-[11px] text-slate-500">+ Advance Refund</p>
              <p className="text-sm font-bold text-indigo-600 dark:text-indigo-400 tabular-nums mt-0.5">
                {formatRs(settlement.advanceWalletBalance)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <p className="text-[11px] text-slate-500">− Loan Payoff</p>
              <p className="text-sm font-bold text-rose-600 dark:text-rose-400 tabular-nums mt-0.5">
                {formatRs(settlement.activeLoanPayoff)}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
              <p className="text-[11px] text-slate-500">− Exit Fee</p>
              <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                {formatRs(settlement.exitAdminFee)}
              </p>
            </div>
          </div>
        </div>

        {/* Remaining Members Impact Proof */}
        <div className="lg:col-span-5 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                Remaining Members Verification
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                Protected
              </span>
            </div>

            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">Metric</th>
                    <th className="px-3 py-2 text-right font-semibold">Before</th>
                    <th className="px-3 py-2 text-right font-semibold">After Exit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      Active Equal Members
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {activeMemberCount}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                      {settlement.afterExit.remainingMembers}
                    </td>
                  </tr>
                  <tr>
                    <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                      Net Cooperative Assets
                    </td>
                    <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                      {formatRs(selectedNetAssets)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                      {formatRs(settlement.afterExit.remainingNetAssets)}
                    </td>
                  </tr>
                  <tr className="bg-emerald-50/50 dark:bg-emerald-500/5">
                    <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white">
                      Per-Member NAV
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                      {formatRs(settlement.grossShareNav)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                      {formatRs(settlement.afterExit.newPerMemberNav)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
            {settlement.activeLoanPayoff > 0 ? (
              <>
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  This member currently has an active loan payoff of{" "}
                  <strong>{formatRs(settlement.activeLoanPayoff)}</strong>. Settle &amp; close the
                  loan in the Loans section when disbursing the net exit payout.
                </span>
              </>
            ) : (
              <>
                <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>
                  <CheckCircle2 className="w-3.5 h-3.5 inline text-emerald-600 mr-1" />
                  Read-only settlement calculator — download the official PDF quote for committee
                  sign-off before deactivating the member account.
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
