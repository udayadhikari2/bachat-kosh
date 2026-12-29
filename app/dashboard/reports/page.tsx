"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  Printer,
  FileSpreadsheet,
  FileDown,
  Landmark,
  Wallet,
  HandCoins,
  Users,
  Megaphone,
  Loader2,
  CheckCircle2,
  Lock,
  CalendarRange,
} from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import FiscalYearReportTab from "@/components/dashboard/FiscalYearReportTab";
import {
  publishMonthlyReportNotice,
  updatePublishedAuditCutoff,
} from "@/lib/actions/notification";
import { NepaliMonthPicker } from "@/components/ui/NepaliMonthPicker";
import { StatusBadge, TableSkeleton, EmptyState, formatRs } from "@/components/ui/Primitives";
import {
  compareNepaliMonths,
  formatNepaliDate,
  getCurrentNepaliDate,
  getPreviousNepaliMonth,
} from "@/lib/domain/nepali-date";
import { useInvalidateFinance, useReportsQuery } from "@/hooks/queries/useDashboardQueries";

type ReportTab = "financial" | "deposits" | "loans" | "equity" | "fiscal";

function MemberCell({
  name,
  accountNumber,
  profileImage,
}: {
  name?: string;
  accountNumber?: string;
  profileImage?: string;
}) {
  const displayName = name || "Unknown";
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="w-7 h-7 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-[11px] flex items-center justify-center overflow-hidden shrink-0 print:border print:border-slate-300">
        {profileImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={profileImage} alt={displayName} className="w-full h-full object-cover" />
        ) : (
          displayName.charAt(0).toUpperCase()
        )}
      </div>
      <div className="min-w-0">
        <p className="font-medium text-slate-900 dark:text-white truncate">{displayName}</p>
        {accountNumber && <p className="text-[11px] text-slate-500">#{accountNumber}</p>}
      </div>
    </div>
  );
}

export default function ReportsPage() {
  const { data: session } = useSession();
  const isPrimaryAdmin =
    (session?.user as { role?: string } | undefined)?.role === "ADMIN" ||
    (session?.user as { role?: string } | undefined)?.role === "DEVELOPER";
  const todayBs = getCurrentNepaliDate();
  const [month, setMonth] = useState(todayBs.monthName || "Baisakh");
  const [year, setYear] = useState(todayBs.year || 2083);
  const [activeTab, setActiveTab] = useState<ReportTab>("financial");
  const [includeCompletedLoans, setIncludeCompletedLoans] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const invalidateFinance = useInvalidateFinance();

  const monthStr = `${month} ${year}`;
  const prevMonthLabel = `Up to ${getPreviousNepaliMonth(monthStr)}`;
  const { data, isLoading } = useReportsQuery(monthStr);

  const org = data?.organization;
  const publishedAudit = org?.publishedAudit;
  const latestPublishedStr =
    publishedAudit?.latestPublishedMonth && publishedAudit?.latestPublishedYear
      ? `${publishedAudit.latestPublishedMonth} ${publishedAudit.latestPublishedYear}`
      : "";
  const isCurrentSelectionPublished =
    Boolean(latestPublishedStr) && compareNepaliMonths(monthStr, latestPublishedStr) <= 0;

  const handlePublishReportNotice = async () => {
    setPublishing(true);
    try {
      const res = await publishMonthlyReportNotice(monthStr);
      if (!res.success) {
        toast.error(("error" in res && res.error) || "Could not publish audit report");
        return;
      }
      toast.success(
        `Audit published up to ${monthStr}! Members can now view & download reports up to ${monthStr}.`
      );
      invalidateFinance();
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublishCutoff = async () => {
    setPublishing(true);
    try {
      const res = await updatePublishedAuditCutoff(null);
      if (!res.success) {
        toast.error(("error" in res && res.error) || "Could not clear published cutoff");
        return;
      }
      toast.success("Member audit visibility cleared until you publish again.");
      invalidateFinance();
    } finally {
      setPublishing(false);
    }
  };
  const stats = data?.stats;
  const health = data?.health;
  const ledger = data?.ledger;
  const ledgerSummary = data?.ledgerSummary;
  const nav = data?.nav;
  const approvedDeposits = data?.deposits?.approved || [];
  const pendingDeposits = data?.deposits?.pending || [];
  const rejectedDeposits = data?.deposits?.rejected || [];
  const unpaidDeposits = data?.deposits?.unpaid || [];
  const activeLoans = data?.loans || [];
  const completedLoans = data?.completedLoans || [];
  const memberEquity = data?.memberEquity || [];

  const visibleLoans = useMemo(
    () => (includeCompletedLoans ? [...activeLoans, ...completedLoans] : activeLoans),
    [includeCompletedLoans, activeLoans, completedLoans]
  );

  const baseline = {
    month: org?.financials?.initialOpeningMonth || "",
    year: org?.financials?.initialOpeningYear || 0,
  };

  const financialRows = [
    {
      label: "Monthly Savings Collection",
      prev: stats?.prev?.totalApprovedAmount || 0,
      curr: stats?.totalApprovedAmount || 0,
      upto: stats?.upto?.totalApprovedAmount || 0,
    },
    {
      label: "Delayed Fines & Loan Penalties",
      prev: stats?.prev?.totalDelayedFinePaid || 0,
      curr: stats?.totalDelayedFinePaid || 0,
      upto: stats?.upto?.totalDelayedFinePaid || 0,
    },
    {
      label: "Service & Renewal Charges",
      prev: stats?.prev?.totalServiceChargePaid || 0,
      curr: stats?.totalServiceChargePaid || 0,
      upto: stats?.upto?.totalServiceChargePaid || 0,
    },
    {
      label: "Loan Interest Collected",
      prev: stats?.prev?.totalLoanInterestPaid || 0,
      curr: stats?.totalLoanInterestPaid || 0,
      upto: stats?.upto?.totalLoanInterestPaid || 0,
    },
    {
      label: "Bank Interest",
      prev: stats?.prev?.bankInterest || 0,
      curr: stats?.bankInterest || 0,
      upto: stats?.upto?.bankInterest || 0,
    },
    {
      label: "NAV / Capital Contributions",
      prev: stats?.prev?.navCollection || 0,
      curr: stats?.navCollection || 0,
      upto: stats?.upto?.navCollection || 0,
    },
    {
      label: "Miscellaneous Revenue",
      prev: stats?.prev?.miscellaneous || 0,
      curr: stats?.miscellaneous || 0,
      upto: stats?.upto?.miscellaneous || 0,
    },
    {
      label: "Advance Credit Inflow",
      prev: stats?.prev?.totalAdvancedPayment || 0,
      curr: stats?.totalAdvancedPayment || 0,
      upto: stats?.upto?.totalAdvancedPayment || 0,
    },
    {
      label: "Less: Advance Credit Used",
      prev: -(stats?.prev?.totalCreditUsed || 0),
      curr: -(stats?.totalCreditUsed || 0),
      upto: -(stats?.upto?.totalCreditUsed || 0),
    },
  ];

  // Totals helpers
  const approvedTotals = approvedDeposits.reduce(
    (acc: any, d: any) => ({
      principal: acc.principal + (Number(d.amount) || 0),
      fine: acc.fine + (Number(d.fineApplied) || 0),
      advance: acc.advance + (Number(d.advancedPayment) || 0),
      creditUsed: acc.creditUsed + (Number(d.creditUsed) || 0),
    }),
    { principal: 0, fine: 0, advance: 0, creditUsed: 0 }
  );

  const loanTotals = visibleLoans.reduce(
    (acc: any, l: any) => ({
      principal: acc.principal + (Number(l.principalAmount) || 0),
      principalPaid: acc.principalPaid + (Number(l.stats?.principalPaid) || 0),
      interestDue:
        acc.interestDue +
        (Number(l.stats?.unpaidBaseInterest) || 0) +
        (Number(l.stats?.unpaidPenaltyInterest) || 0),
      feesDue:
        acc.feesDue + (Number(l.stats?.unpaidSC) || 0) + (Number(l.stats?.unpaidRenewal) || 0),
      totalPaid: acc.totalPaid + (Number(l.stats?.totalPaid) || 0),
      outstanding: acc.outstanding + (Number(l.stats?.outstandingAmount) || 0),
    }),
    { principal: 0, principalPaid: 0, interestDue: 0, feesDue: 0, totalPaid: 0, outstanding: 0 }
  );

  const equityTotals = memberEquity.reduce(
    (acc: any, m: any) => ({
      deposited: acc.deposited + (Number(m.totalDeposited) || 0),
      advance: acc.advance + (Number(m.advanceBalance) || 0),
      activeLoan: acc.activeLoan + (Number(m.activeLoanBalance) || 0),
      shareNav: acc.shareNav + (Number(m.estimatedShareValue) || 0),
    }),
    { deposited: 0, advance: 0, activeLoan: 0, shareNav: 0 }
  );

  const handlePrint = () => {
    window.print();
  };

  const handleExportExcel = async () => {
    if (!data) return;
    const XLSX = await import("xlsx");
    const wb = XLSX.utils.book_new();

    if (activeTab === "financial") {
      const cashbookRows = [
        { Item: "Opening Bank Balance", Amount: ledgerSummary?.openingBalance || 0 },
        { Item: "Deposits Cash Inflow", Amount: ledger?.totalDeposits || 0 },
        { Item: "Loan Repayments Inflow", Amount: ledger?.totalLoanRepaid || 0 },
        { Item: "Bank Interest Inflow", Amount: ledger?.bankInterest || 0 },
        { Item: "Total Cash Inflow (Credits)", Amount: ledgerSummary?.totalCashInflow || 0 },
        { Item: "Loans Disbursed Outflow", Amount: ledger?.totalLoanDisbursed || 0 },
        { Item: "Bank Charges Outflow", Amount: ledger?.bankCharges || 0 },
        { Item: "Operating Expenditure Outflow", Amount: ledger?.totalExpenditure || 0 },
        { Item: "Total Cash Outflow (Debits)", Amount: ledgerSummary?.totalCashOutflow || 0 },
        { Item: "Closing Bank Balance", Amount: ledgerSummary?.closingBalance || 0 },
        { Item: "Total Cooperative Valuation", Amount: nav?.totalValuation || 0 },
        { Item: "Net Cooperative Assets", Amount: nav?.netAssets || 0 },
        { Item: `Per-Member NAV (${data.activeMemberCount} active)`, Amount: nav?.perMemberNetAssets || 0 },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cashbookRows), "Cashbook & NAV");

      const revRows = [
        ...financialRows.map((r) => ({
          Category: r.label,
          [prevMonthLabel]: r.prev,
          [monthStr]: r.curr,
          "Cumulative Up To": r.upto,
        })),
        {
          Category: "Grand Total Net Collection",
          [prevMonthLabel]: stats?.prev?.grandTotalCollection || 0,
          [monthStr]: stats?.grandTotalCollection || 0,
          "Cumulative Up To": stats?.upto?.grandTotalCollection || 0,
        },
      ];
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(revRows), "Collection Statement");
    } else if (activeTab === "deposits") {
      const mapDepositRows = (list: any[]) =>
        list.map((d: any) => ({
          Member: d.userId?.name || "Unknown",
          "Account #": d.userId?.accountNumber || "N/A",
          Type: d.depositType || "MONTHLY",
          "Date (BS)": d.isVirtual ? "Unpaid" : formatNepaliDate(d.depositDate),
          Principal: d.amount || 0,
          Fine: d.fineApplied || 0,
          Advance: d.advancedPayment || 0,
          "Credit Used": d.creditUsed || 0,
          Status: d.isVirtual ? "UNPAID" : d.status,
          Remarks: d.remarks || "",
        }));

      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapDepositRows(approvedDeposits)), "Approved");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapDepositRows(pendingDeposits)), "Pending");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapDepositRows(rejectedDeposits)), "Rejected");
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(mapDepositRows(unpaidDeposits)), "Unpaid");
    } else if (activeTab === "loans") {
      const rows = visibleLoans.map((l: any) => ({
        Borrower: l.userId?.name || "Unknown",
        "Account #": l.userId?.accountNumber || "N/A",
        "Activated (BS)": l.activatedAt ? formatNepaliDate(l.activatedAt) : "—",
        "Due (BS)": l.dueDate ? formatNepaliDate(l.dueDate) : "—",
        Principal: l.principalAmount || 0,
        "Principal Paid": l.stats?.principalPaid || 0,
        "Unpaid Interest":
          (l.stats?.unpaidBaseInterest || 0) + (l.stats?.unpaidPenaltyInterest || 0),
        "Unpaid Fees": (l.stats?.unpaidSC || 0) + (l.stats?.unpaidRenewal || 0),
        "Total Paid": l.stats?.totalPaid || 0,
        Outstanding: l.stats?.outstandingAmount || 0,
        Status: l.stats?.isOverdue ? "OVERDUE" : l.status,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Loan Portfolio");
    } else {
      const rows = memberEquity.map((m: any) => ({
        Member: m.name,
        "Account #": m.accountNumber,
        "Committee Role": m.committeeRole,
        "Deposits Count": m.depositCount,
        "Total Deposited": m.totalDeposited,
        "Advance Balance": m.advanceBalance,
        "Active Loan": m.activeLoanBalance,
        "Estimated Share (NAV)": m.estimatedShareValue,
      }));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Member Equity");
    }

    XLSX.writeFile(wb, `${activeTab}-report-${monthStr.replace(/\s+/g, "-")}.xlsx`);
    toast.success("Excel report downloaded.");
  };

  const handleExportPdf = async () => {
    if (!data) return;
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
      import("jspdf"),
      import("jspdf-autotable"),
    ]);

    const doc = new jsPDF();
    doc.setFontSize(15);
    doc.setTextColor(6, 95, 70);
    doc.text(`${org?.name || "Hamro Bachat Cooperative"}`, 14, 16);

    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    const titleLabel = tabs.find((t) => t.id === activeTab)?.label || "Official Report";
    doc.text(`${titleLabel.toUpperCase()} — ${monthStr}`, 14, 23);

    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Bank: ${org?.bankDetails?.bankName || "—"} (${org?.bankDetails?.accountNo || "—"})  |  Generated: ${formatNepaliDate(new Date())}`,
      14,
      29
    );

    if (activeTab === "financial") {
      autoTable(doc, {
        startY: 34,
        head: [["Category", prevMonthLabel, monthStr, "Cumulative Up To"]],
        body: [
          ...financialRows.map((r) => [
            r.label,
            formatRs(r.prev),
            formatRs(r.curr),
            formatRs(r.upto),
          ]),
          [
            "Grand Total Net Collection",
            formatRs(stats?.prev?.grandTotalCollection || 0),
            formatRs(stats?.grandTotalCollection || 0),
            formatRs(stats?.upto?.grandTotalCollection || 0),
          ],
        ],
        headStyles: { fillColor: [5, 150, 105] },
      });

      const y1 = (doc as any).lastAutoTable?.finalY || 120;
      autoTable(doc, {
        startY: y1 + 8,
        head: [["Bank Cashbook & Net Asset Valuation", "Amount (NPR)"]],
        body: [
          ["Opening Bank Balance", formatRs(ledgerSummary?.openingBalance)],
          ["Total Cash Inflow (Credits)", formatRs(ledgerSummary?.totalCashInflow)],
          ["Total Cash Outflow (Debits)", formatRs(ledgerSummary?.totalCashOutflow)],
          ["Closing Bank Balance", formatRs(ledgerSummary?.closingBalance)],
          ["Active Loan Principal Receivable", formatRs(health?.totalActiveLoans)],
          ["Accrued Interest & Unpaid Fees", formatRs((health?.totalAccruedInterestActive || 0) + (health?.totalOutstandingFeesActive || 0))],
          ["Less: Member Advance Liability", formatRs(-(health?.totalAdvancePaidActive || 0))],
          ["Net Cooperative Assets", formatRs(nav?.netAssets)],
          [`Per-Member NAV (${data.activeMemberCount} Active Members)`, formatRs(nav?.perMemberNetAssets)],
        ],
        headStyles: { fillColor: [30, 58, 138] },
      });

      const y2 = Math.min(265, ((doc as any).lastAutoTable?.finalY || 220) + 22);
      doc.setFontSize(9);
      doc.setTextColor(51, 65, 85);
      doc.line(14, y2, 62, y2);
      doc.line(80, y2, 128, y2);
      doc.line(146, y2, 196, y2);
      doc.text("Prepared By", 26, y2 + 5);
      doc.text("Treasurer / Sachib", 88, y2 + 5);
      doc.text("Chairperson / Adhyaksha", 150, y2 + 5);
    } else if (activeTab === "deposits") {
      autoTable(doc, {
        startY: 34,
        head: [["1. Approved Deposits", "Account #", "Type", "Date (BS)", "Principal", "Fine", "Advance"]],
        body:
          approvedDeposits.length > 0
            ? [
                ...approvedDeposits.map((d: any) => [
                  d.userId?.name || "Unknown",
                  d.userId?.accountNumber || "—",
                  d.depositType || "MONTHLY",
                  formatNepaliDate(d.depositDate),
                  formatRs(d.amount),
                  formatRs(d.fineApplied),
                  formatRs(d.advancedPayment),
                ]),
                [
                  `TOTAL (${approvedDeposits.length})`,
                  "",
                  "",
                  "",
                  formatRs(approvedTotals.principal),
                  formatRs(approvedTotals.fine),
                  formatRs(approvedTotals.advance),
                ],
              ]
            : [["No approved deposits", "", "", "", "", "", ""]],
        headStyles: { fillColor: [5, 150, 105] },
      });

      const sections = [
        { title: `2. Pending Deposits (${pendingDeposits.length})`, rows: pendingDeposits, color: [217, 119, 6] as [number, number, number] },
        { title: `3. Rejected Deposits (${rejectedDeposits.length})`, rows: rejectedDeposits, color: [225, 29, 72] as [number, number, number] },
        { title: `4. Unpaid Members (${unpaidDeposits.length})`, rows: unpaidDeposits, color: [71, 85, 105] as [number, number, number] },
      ];

      for (const sec of sections) {
        if (sec.rows.length === 0) continue;
        const startY = ((doc as any).lastAutoTable?.finalY || 100) + 8;
        autoTable(doc, {
          startY,
          head: [[sec.title, "Account #", "Amount", "Remarks"]],
          body: sec.rows.map((d: any) => [
            d.userId?.name || "Unknown",
            d.userId?.accountNumber || "—",
            formatRs(d.amount),
            d.remarks || (d.isVirtual ? "Unpaid" : "—"),
          ]),
          headStyles: { fillColor: sec.color },
        });
      }
    } else if (activeTab === "loans") {
      autoTable(doc, {
        startY: 34,
        head: [["Borrower", "Principal", "Prin. Paid", "Int. Due", "Fees Due", "Total Paid", "Outstanding", "Status"]],
        body: [
          ...visibleLoans.map((l: any) => [
            `${l.userId?.name || "Unknown"} (#${l.userId?.accountNumber || "—"})`,
            formatRs(l.principalAmount),
            formatRs(l.stats?.principalPaid),
            formatRs((l.stats?.unpaidBaseInterest || 0) + (l.stats?.unpaidPenaltyInterest || 0)),
            formatRs((l.stats?.unpaidSC || 0) + (l.stats?.unpaidRenewal || 0)),
            formatRs(l.stats?.totalPaid),
            formatRs(l.stats?.outstandingAmount),
            l.stats?.isOverdue ? "OVERDUE" : l.status,
          ]),
          [
            `TOTAL (${visibleLoans.length})`,
            formatRs(loanTotals.principal),
            formatRs(loanTotals.principalPaid),
            formatRs(loanTotals.interestDue),
            formatRs(loanTotals.feesDue),
            formatRs(loanTotals.totalPaid),
            formatRs(loanTotals.outstanding),
            "",
          ],
        ],
        headStyles: { fillColor: [5, 150, 105] },
      });
    } else {
      autoTable(doc, {
        startY: 34,
        head: [["Member", "Account #", "Role", "Deposits", "Total Deposited", "Advance", "Active Loan", "Est. NAV"]],
        body: [
          ...memberEquity.map((m: any) => [
            m.name,
            m.accountNumber,
            m.committeeRole,
            String(m.depositCount || 0),
            formatRs(m.totalDeposited),
            formatRs(m.advanceBalance),
            formatRs(m.activeLoanBalance),
            formatRs(m.estimatedShareValue),
          ]),
          [
            `TOTAL (${memberEquity.length})`,
            "",
            "",
            "",
            formatRs(equityTotals.deposited),
            formatRs(equityTotals.advance),
            formatRs(equityTotals.activeLoan),
            formatRs(equityTotals.shareNav),
          ],
        ],
        headStyles: { fillColor: [5, 150, 105] },
      });
    }

    doc.save(`${activeTab}-report-${monthStr.replace(/\s+/g, "-")}.pdf`);
    toast.success("Official PDF report downloaded.");
  };

  const tabs = [
    { id: "financial" as const, label: "Financial Statement", icon: Landmark },
    { id: "deposits" as const, label: "Monthly Deposits", icon: Wallet },
    { id: "loans" as const, label: "Loan Portfolio", icon: HandCoins },
    { id: "equity" as const, label: "Member Equity Audit", icon: Users },
    { id: "fiscal" as const, label: "Fiscal Year (AGM)", icon: CalendarRange },
  ];

  return (
    <div className="space-y-6">
      <div className="no-print space-y-5">
        <PageHeader
          title="Reports & Compliance"
          description="Unified, auditable reports with 100% parity across screen preview, Print, PDF, and Excel."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <NepaliMonthPicker
                month={month}
                year={year}
                baselineMonth={baseline.month}
                baselineYear={baseline.year}
                onChange={(m, y) => {
                  setMonth(m);
                  setYear(y);
                }}
              />
              <button
                type="button"
                onClick={handlePrint}
                disabled={isLoading}
                className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={isLoading}
                className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                Excel
              </button>
              <button
                type="button"
                onClick={handlePublishReportNotice}
                disabled={isLoading || publishing}
                className="h-9 px-3.5 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {publishing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Megaphone className="w-4 h-4" />
                )}
                Publish Audit ({monthStr})
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                disabled={isLoading}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                PDF
              </button>
            </div>
          }
        />

        {/* Member Publish Cutoff Status Bar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs ${
            latestPublishedStr
              ? "bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200"
              : "bg-amber-50/70 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-200"
          }`}
        >
          <div className="flex items-center gap-2">
            {latestPublishedStr ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <Lock className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            <span>
              {latestPublishedStr ? (
                <>
                  <strong>Published to Members Up To: {latestPublishedStr}</strong>
                  {publishedAudit?.publishedAt
                    ? ` (Published ${formatNepaliDate(publishedAudit.publishedAt)})`
                    : ""}
                  {!isCurrentSelectionPublished && (
                    <span className="ml-1.5 font-semibold text-amber-700 dark:text-amber-300">
                      • {monthStr} is currently hidden from members until published.
                    </span>
                  )}
                </>
              ) : (
                <>
                  <strong>No Audit Published to Members Yet:</strong> Click{" "}
                  <em>Publish Audit ({monthStr})</em> when ready so members can view &amp; download
                  audited reports up to that month.
                </>
              )}
            </span>
          </div>
          {latestPublishedStr && isPrimaryAdmin && (
            <button
              type="button"
              disabled={publishing}
              onClick={handleUnpublishCutoff}
              className="font-semibold text-rose-700 dark:text-rose-400 hover:underline cursor-pointer shrink-0 disabled:opacity-50"
            >
              Hide All From Members
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-emerald-600 text-white"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {activeTab === "loans" && (
            <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={includeCompletedLoans}
                onChange={(e) => setIncludeCompletedLoans(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
              Include Completed Loans ({completedLoans.length})
            </label>
          )}
        </div>
      </div>

      {/* Printable Report Surface */}
      <div className="print-only-container rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-xs space-y-6">
        {/* Official Letterhead */}
        <div className="border-b-2 border-slate-200 dark:border-slate-800 pb-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              {org?.name || "Hamro Bachat Cooperative"}
            </p>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white mt-0.5">
              {tabs.find((t) => t.id === activeTab)?.label} — {monthStr}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Official Cooperative Compliance &amp; Audit Statement
            </p>
          </div>
          <div className="text-right text-xs text-slate-500 space-y-0.5">
            <p>
              Bank: <strong className="text-slate-700 dark:text-slate-300">{org?.bankDetails?.bankName || "—"}</strong>
            </p>
            <p>
              Account #: <strong className="text-slate-700 dark:text-slate-300">{org?.bankDetails?.accountNo || "—"}</strong>
            </p>
            <p>Generated: {formatNepaliDate(new Date())}</p>
          </div>
        </div>

        {isLoading ? (
          <TableSkeleton rows={6} />
        ) : activeTab === "financial" ? (
          <div className="space-y-6">
            {/* Bank Cashbook 4-KPI Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500">Opening Balance</p>
                <p className="text-lg font-bold tabular-nums mt-1">
                  {formatRs(ledgerSummary?.openingBalance)}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                <p className="text-xs text-emerald-700 dark:text-emerald-300">Total Cash Inflow</p>
                <p className="text-lg font-bold tabular-nums mt-1 text-emerald-800 dark:text-emerald-200">
                  {formatRs(ledgerSummary?.totalCashInflow)}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-rose-50/60 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30">
                <p className="text-xs text-rose-700 dark:text-rose-300">Total Cash Outflow</p>
                <p className="text-lg font-bold tabular-nums mt-1 text-rose-800 dark:text-rose-200">
                  {formatRs(ledgerSummary?.totalCashOutflow)}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30">
                <p className="text-xs text-blue-700 dark:text-blue-300">Closing Bank Balance</p>
                <p className="text-lg font-bold tabular-nums mt-1 text-blue-800 dark:text-blue-200">
                  {formatRs(ledgerSummary?.closingBalance)}
                </p>
              </div>
            </div>

            {/* 4-Column Collection & Revenue Statement */}
            <div className="overflow-x-auto">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                1. Collection &amp; Revenue Statement
              </h3>
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                    <th className="py-2.5">Statement Line Item</th>
                    <th className="py-2.5 text-right">{prevMonthLabel}</th>
                    <th className="py-2.5 text-right">{monthStr}</th>
                    <th className="py-2.5 text-right">Cumulative Up To</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {financialRows.map((r) => (
                    <tr key={r.label}>
                      <td className="py-2.5 font-medium">{r.label}</td>
                      <td className="py-2.5 text-right tabular-nums text-slate-600 dark:text-slate-400">
                        {formatRs(r.prev)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums">{formatRs(r.curr)}</td>
                      <td className="py-2.5 text-right tabular-nums font-semibold">
                        {formatRs(r.upto)}
                      </td>
                    </tr>
                  ))}
                  <tr className="font-bold bg-emerald-50/60 dark:bg-emerald-500/10 border-t-2 border-emerald-200 dark:border-emerald-500/30">
                    <td className="py-3">Grand Total Net Collection</td>
                    <td className="py-3 text-right tabular-nums">
                      {formatRs(stats?.prev?.grandTotalCollection || 0)}
                    </td>
                    <td className="py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                      {formatRs(stats?.grandTotalCollection || 0)}
                    </td>
                    <td className="py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                      {formatRs(stats?.upto?.grandTotalCollection || 0)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Balance Sheet & NAV Reconciliation */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-sm">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 pb-1 border-b border-slate-200 dark:border-slate-800">
                  2. Cooperative Assets &amp; Receivables
                </h3>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Closing Bank Cash</span>
                  <strong className="tabular-nums">{formatRs(ledgerSummary?.closingBalance)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Active Loan Principal</span>
                  <strong className="tabular-nums">{formatRs(health?.totalActiveLoans)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Accrued Loan Interest</span>
                  <strong className="tabular-nums">{formatRs(health?.totalAccruedInterestActive)}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Unpaid Loan Fees</span>
                  <strong className="tabular-nums">{formatRs(health?.totalOutstandingFeesActive)}</strong>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 font-bold">
                  <span>Total Cooperative Valuation</span>
                  <span className="tabular-nums text-indigo-700 dark:text-indigo-400">
                    {formatRs(nav?.totalValuation)}
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-sm">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 pb-1 border-b border-slate-200 dark:border-slate-800">
                  3. Liabilities &amp; Member Net Asset Value (NAV)
                </h3>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Member Advance Liability</span>
                  <strong className="tabular-nums text-amber-600">
                    {formatRs(health?.totalAdvancePaidActive)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Cumulative Bank Charges &amp; Expenses</span>
                  <strong className="tabular-nums text-rose-600">
                    {formatRs((stats?.upto?.bankCharges || 0) + (stats?.upto?.totalExpenditure || 0))}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Active Member Count</span>
                  <strong className="tabular-nums">{data?.activeMemberCount || 0}</strong>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 font-bold">
                  <span>Net Cooperative Assets</span>
                  <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatRs(nav?.netAssets)}
                  </span>
                </div>
                <div className="flex justify-between font-extrabold text-base">
                  <span>Per-Member Share Value (NAV)</span>
                  <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatRs(nav?.perMemberNetAssets)}
                  </span>
                </div>
              </div>
            </div>

            {/* Official Signatory Block (Print & Screen) */}
            <div className="grid grid-cols-3 gap-6 pt-10 text-center text-xs text-slate-600 dark:text-slate-400">
              <div className="border-t border-slate-400 dark:border-slate-600 pt-2">
                <p className="font-semibold text-slate-900 dark:text-white">Prepared By</p>
                <p>Accounts / Administration</p>
              </div>
              <div className="border-t border-slate-400 dark:border-slate-600 pt-2">
                <p className="font-semibold text-slate-900 dark:text-white">Treasurer / Sachib</p>
                <p>{org?.name || "Cooperative"}</p>
              </div>
              <div className="border-t border-slate-400 dark:border-slate-600 pt-2">
                <p className="font-semibold text-slate-900 dark:text-white">Chairperson / Adhyaksha</p>
                <p>Approved &amp; Verified</p>
              </div>
            </div>
          </div>
        ) : activeTab === "deposits" ? (
          <div className="space-y-6">
            {/* Monthly Deposit KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                <p className="text-xs text-emerald-700 dark:text-emerald-300">Approved</p>
                <p className="text-lg font-extrabold tabular-nums">
                  {approvedDeposits.length}{" "}
                  <span className="text-xs font-semibold">
                    ({formatRs(approvedTotals.principal + approvedTotals.fine + approvedTotals.advance)})
                  </span>
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                <p className="text-xs text-amber-700 dark:text-amber-300">Pending Review</p>
                <p className="text-lg font-extrabold tabular-nums">{pendingDeposits.length}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30">
                <p className="text-xs text-rose-700 dark:text-rose-300">Rejected</p>
                <p className="text-lg font-extrabold tabular-nums">{rejectedDeposits.length}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500">Unpaid Members</p>
                <p className="text-lg font-extrabold tabular-nums text-rose-600">
                  {unpaidDeposits.length}
                </p>
              </div>
            </div>

            {/* 1. Approved Deposits */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                1. Approved Deposits ({approvedDeposits.length})
              </h3>
              {approvedDeposits.length === 0 ? (
                <p className="text-xs text-slate-500">No approved deposits in {monthStr}.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                        <th className="py-2">Member</th>
                        <th className="py-2">Type</th>
                        <th className="py-2">Date (BS)</th>
                        <th className="py-2 text-right">Principal</th>
                        <th className="py-2 text-right">Fine</th>
                        <th className="py-2 text-right">Advance</th>
                        <th className="py-2 text-right">Credit Used</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {approvedDeposits.map((d: any) => (
                        <tr key={d._id}>
                          <td className="py-2">
                            <MemberCell
                              name={d.userId?.name}
                              accountNumber={d.userId?.accountNumber}
                              profileImage={d.userId?.profileImage}
                            />
                          </td>
                          <td className="py-2 text-xs">{d.depositType || "MONTHLY"}</td>
                          <td className="py-2 text-xs">{formatNepaliDate(d.depositDate)}</td>
                          <td className="py-2 text-right tabular-nums">{formatRs(d.amount)}</td>
                          <td className="py-2 text-right tabular-nums">{formatRs(d.fineApplied)}</td>
                          <td className="py-2 text-right tabular-nums">{formatRs(d.advancedPayment)}</td>
                          <td className="py-2 text-right tabular-nums">{formatRs(d.creditUsed)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="font-bold bg-slate-50 dark:bg-slate-950 border-t-2 border-slate-200 dark:border-slate-800">
                        <td colSpan={3} className="py-2.5">
                          Approved Totals ({approvedDeposits.length})
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {formatRs(approvedTotals.principal)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {formatRs(approvedTotals.fine)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {formatRs(approvedTotals.advance)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {formatRs(approvedTotals.creditUsed)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>

            {/* 2. Pending Deposits */}
            {pendingDeposits.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  2. Pending Review Deposits ({pendingDeposits.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                        <th className="py-2">Member</th>
                        <th className="py-2">Date (BS)</th>
                        <th className="py-2 text-right">Amount</th>
                        <th className="py-2">Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {pendingDeposits.map((d: any) => (
                        <tr key={d._id}>
                          <td className="py-2">
                            <MemberCell
                              name={d.userId?.name}
                              accountNumber={d.userId?.accountNumber}
                              profileImage={d.userId?.profileImage}
                            />
                          </td>
                          <td className="py-2 text-xs">{formatNepaliDate(d.depositDate)}</td>
                          <td className="py-2 text-right tabular-nums font-semibold">
                            {formatRs(d.amount)}
                          </td>
                          <td className="py-2 text-xs text-slate-500">{d.remarks || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 3. Rejected Deposits */}
            {rejectedDeposits.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                  3. Rejected Deposits ({rejectedDeposits.length})
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                        <th className="py-2">Member</th>
                        <th className="py-2">Date (BS)</th>
                        <th className="py-2 text-right">Amount</th>
                        <th className="py-2">Rejection Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {rejectedDeposits.map((d: any) => (
                        <tr key={d._id}>
                          <td className="py-2">
                            <MemberCell
                              name={d.userId?.name}
                              accountNumber={d.userId?.accountNumber}
                              profileImage={d.userId?.profileImage}
                            />
                          </td>
                          <td className="py-2 text-xs">{formatNepaliDate(d.depositDate)}</td>
                          <td className="py-2 text-right tabular-nums">{formatRs(d.amount)}</td>
                          <td className="py-2 text-xs text-rose-600 dark:text-rose-400">
                            {d.remarks || "Rejected"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 4. Unpaid Members */}
            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                4. Unpaid Members ({unpaidDeposits.length})
              </h3>
              {unpaidDeposits.length === 0 ? (
                <p className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                  100% of active members have paid or submitted for {monthStr}!
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {unpaidDeposits.map((d: any) => (
                    <div
                      key={d._id}
                      className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <MemberCell
                        name={d.userId?.name}
                        accountNumber={d.userId?.accountNumber}
                        profileImage={d.userId?.profileImage}
                      />
                      <span className="font-semibold tabular-nums text-rose-600 shrink-0">
                        {formatRs(d.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : activeTab === "loans" ? (
          visibleLoans.length === 0 ? (
            <EmptyState title="No loans to report" />
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500">Loans Listed</p>
                  <p className="text-lg font-extrabold tabular-nums">{visibleLoans.length}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30">
                  <p className="text-xs text-blue-700 dark:text-blue-300">Principal Sanctioned</p>
                  <p className="text-lg font-extrabold tabular-nums">{formatRs(loanTotals.principal)}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">Total Repaid</p>
                  <p className="text-lg font-extrabold tabular-nums">{formatRs(loanTotals.totalPaid)}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                  <p className="text-xs text-amber-700 dark:text-amber-300">Total Outstanding</p>
                  <p className="text-lg font-extrabold tabular-nums">{formatRs(loanTotals.outstanding)}</p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                      <th className="py-2.5">Borrower</th>
                      <th className="py-2.5">Activated / Due</th>
                      <th className="py-2.5 text-right">Principal</th>
                      <th className="py-2.5 text-right">Prin. Paid</th>
                      <th className="py-2.5 text-right">Int. Due</th>
                      <th className="py-2.5 text-right">Fees Due</th>
                      <th className="py-2.5 text-right">Outstanding</th>
                      <th className="py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {visibleLoans.map((l: any) => (
                      <tr key={l._id}>
                        <td className="py-2.5">
                          <MemberCell
                            name={l.userId?.name}
                            accountNumber={l.userId?.accountNumber}
                            profileImage={l.userId?.profileImage}
                          />
                        </td>
                        <td className="py-2.5 text-xs text-slate-500">
                          <p>{l.activatedAt ? formatNepaliDate(l.activatedAt) : "—"}</p>
                          {l.dueDate && <p>Due: {formatNepaliDate(l.dueDate)}</p>}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {formatRs(l.principalAmount)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {formatRs(l.stats?.principalPaid)}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {formatRs(
                            (l.stats?.unpaidBaseInterest || 0) +
                              (l.stats?.unpaidPenaltyInterest || 0)
                          )}
                        </td>
                        <td className="py-2.5 text-right tabular-nums">
                          {formatRs((l.stats?.unpaidSC || 0) + (l.stats?.unpaidRenewal || 0))}
                        </td>
                        <td className="py-2.5 text-right tabular-nums font-bold">
                          {formatRs(l.stats?.outstandingAmount)}
                        </td>
                        <td className="py-2.5">
                          <StatusBadge status={l.stats?.isOverdue ? "OVERDUE" : l.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="font-bold bg-slate-50 dark:bg-slate-950 border-t-2 border-slate-200 dark:border-slate-800">
                      <td colSpan={2} className="py-3">
                        Portfolio Totals ({visibleLoans.length} loans)
                      </td>
                      <td className="py-3 text-right tabular-nums">{formatRs(loanTotals.principal)}</td>
                      <td className="py-3 text-right tabular-nums">{formatRs(loanTotals.principalPaid)}</td>
                      <td className="py-3 text-right tabular-nums">{formatRs(loanTotals.interestDue)}</td>
                      <td className="py-3 text-right tabular-nums">{formatRs(loanTotals.feesDue)}</td>
                      <td className="py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatRs(loanTotals.outstanding)}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )
        ) : memberEquity.length === 0 ? (
          <EmptyState title="No active members found" />
        ) : (
          <div className="space-y-4">
            {/* Member Equity Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <p className="text-xs text-slate-500">Active Members</p>
                <p className="text-lg font-extrabold tabular-nums">{memberEquity.length}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30">
                <p className="text-xs text-emerald-700 dark:text-emerald-300">Cumulative Savings</p>
                <p className="text-lg font-extrabold tabular-nums">{formatRs(equityTotals.deposited)}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30">
                <p className="text-xs text-indigo-700 dark:text-indigo-300">Advance Credit Pool</p>
                <p className="text-lg font-extrabold tabular-nums">{formatRs(equityTotals.advance)}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30">
                <p className="text-xs text-amber-700 dark:text-amber-300">Active Loan Principal</p>
                <p className="text-lg font-extrabold tabular-nums">{formatRs(equityTotals.activeLoan)}</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
                    <th className="py-2.5">Member</th>
                    <th className="py-2.5">Role</th>
                    <th className="py-2.5 text-right">Deposits</th>
                    <th className="py-2.5 text-right">Total Deposited</th>
                    <th className="py-2.5 text-right">Advance Wallet</th>
                    <th className="py-2.5 text-right">Active Loan</th>
                    <th className="py-2.5 text-right">Est. Share (NAV)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {memberEquity.map((m: any) => (
                    <tr key={m.userId}>
                      <td className="py-2.5">
                        <MemberCell
                          name={m.name}
                          accountNumber={m.accountNumber}
                          profileImage={m.profileImage}
                        />
                      </td>
                      <td className="py-2.5 text-xs text-slate-500">{m.committeeRole}</td>
                      <td className="py-2.5 text-right tabular-nums text-xs text-slate-500">
                        {m.depositCount || 0}
                      </td>
                      <td className="py-2.5 text-right tabular-nums font-semibold">
                        {formatRs(m.totalDeposited)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-indigo-600 dark:text-indigo-400">
                        {formatRs(m.advanceBalance)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-amber-600 dark:text-amber-400">
                        {formatRs(m.activeLoanBalance)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {formatRs(m.estimatedShareValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-bold bg-slate-50 dark:bg-slate-950 border-t-2 border-slate-200 dark:border-slate-800">
                    <td colSpan={3} className="py-3">
                      Cooperative Totals ({memberEquity.length} members)
                    </td>
                    <td className="py-3 text-right tabular-nums">{formatRs(equityTotals.deposited)}</td>
                    <td className="py-3 text-right tabular-nums text-indigo-600 dark:text-indigo-400">
                      {formatRs(equityTotals.advance)}
                    </td>
                    <td className="py-3 text-right tabular-nums text-amber-600 dark:text-amber-400">
                      {formatRs(equityTotals.activeLoan)}
                    </td>
                    <td className="py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatRs(equityTotals.shareNav)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {activeTab === "fiscal" && <FiscalYearReportTab baselineYear={baseline.year} />}
      </div>
    </div>
  );
}
