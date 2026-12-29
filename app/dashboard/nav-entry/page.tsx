"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import {
  FileDown,
  UserPlus,
  CheckCircle2,
  ShieldCheck,
  Info,
  Landmark,
  Users,
  Wallet,
  HandCoins,
  X,
  Loader2,
  Sparkles,
  Scale,
} from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import MemberExitNavPanel from "@/components/dashboard/MemberExitNavPanel";
import { NepaliMonthPicker } from "@/components/ui/NepaliMonthPicker";
import { MemberSearchPicker, type MemberOption } from "@/components/ui/MemberSearchPicker";
import { TableSkeleton, EmptyState, formatRs } from "@/components/ui/Primitives";
import {
  formatNepaliDate,
  getCurrentNepaliDate,
  getNextNepaliMonth,
  parseNepaliMonth,
} from "@/lib/domain/nepali-date";
import {
  calculateNewMemberEntryNav,
  type EntryNavValuationMode,
} from "@/lib/domain/ledger-math";
import {
  useInvalidateFinance,
  useNavValuationQuery,
} from "@/hooks/queries/useDashboardQueries";
import { enrollMemberWithEntryNav } from "@/lib/actions/nav-entry";

export default function NavEntryPage() {
  const { data: session } = useSession();
  const role = (session?.user as { role?: string } | undefined)?.role;
  const isPrimaryAdmin = role === "ADMIN" || role === "DEVELOPER";

  const todayBs = getCurrentNepaliDate();
  const [month, setMonth] = useState(todayBs.monthName || "Baisakh");
  const [year, setYear] = useState(todayBs.year || 2083);

  // Interactive calculator state
  const [sectionTab, setSectionTab] = useState<"entry" | "exit">("entry");
  const [mode, setMode] = useState<EntryNavValuationMode>("FAIR_MARKET");
  const [newMembersCount, setNewMembersCount] = useState(1);
  const [includeCurrentMonthDeposit, setIncludeCurrentMonthDeposit] = useState(false);
  const [admissionFee, setAdmissionFee] = useState<number>(0);

  // Enrollment modal state
  const [showEnrollModal, setShowEnrollModal] = useState(false);
  const [enrollmentType, setEnrollmentType] = useState<"NEW_MEMBER" | "EXISTING_MEMBER">(
    "NEW_MEMBER"
  );
  const [existingMemberId, setExistingMemberId] = useState("");
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newAccountNumber, setNewAccountNumber] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPassword, setNewPassword] = useState("User@123");
  const [overrideNavAmount, setOverrideNavAmount] = useState<string>("");
  const [startMonthName, setStartMonthName] = useState<string>("");
  const [startYearNum, setStartYearNum] = useState<number>(todayBs.year || 2083);
  const [enrollRemarks, setEnrollRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const invalidateFinance = useInvalidateFinance();
  const monthStr = `${month} ${year}`;
  const { data, isLoading } = useNavValuationQuery(monthStr);

  const org = data?.organization;
  const upto = data?.upto;
  const health = data?.health;
  const ledgerSummary = data?.ledgerSummary;
  const activeMemberCount: number = data?.activeMemberCount || 0;
  const activeMembers: MemberOption[] = data?.activeMembers || [];
  const recentNavEntries: any[] = data?.recentNavEntries || [];
  const monthlyDepositAmount: number = org?.config?.monthlyDepositAmount || 1000;
  const nextMonthStr: string = data?.nextMonth || getNextNepaliMonth(monthStr);

  // Live reactive calculation using the canonical domain engine
  const quote = useMemo(() => {
    if (!upto) return null;
    return calculateNewMemberEntryNav({
      grandTotalCollection: upto.grandTotalCollection || 0,
      accruedInterestActive: health?.totalAccruedInterestActive || 0,
      outstandingFeesActive: health?.totalOutstandingFeesActive || 0,
      advancePaidActive: health?.totalAdvancePaidActive || 0,
      bankChargesUpto: upto.bankCharges || 0,
      expenditureUpto: upto.totalExpenditure || 0,
      activeMemberCount,
      baseSavingsUpto: upto.totalApprovedAmount || 0,
      mode,
      newMembersCount,
      includeCurrentMonthDeposit,
      monthlyDepositAmount,
      admissionFee,
    });
  }, [
    upto,
    health,
    activeMemberCount,
    mode,
    newMembersCount,
    includeCurrentMonthDeposit,
    monthlyDepositAmount,
    admissionFee,
  ]);

  const effectiveStartingMonthlyStr = useMemo(() => {
    return includeCurrentMonthDeposit ? monthStr : nextMonthStr;
  }, [includeCurrentMonthDeposit, monthStr, nextMonthStr]);

  const openEnrollModal = () => {
    if (!quote) return;
    setOverrideNavAmount(String(quote.baseEntryNav));
    const parsedDefaultStart = parseNepaliMonth(effectiveStartingMonthlyStr);
    if (parsedDefaultStart.valid) {
      setStartMonthName(parsedDefaultStart.monthName);
      setStartYearNum(parsedDefaultStart.year);
    } else {
      setStartMonthName(month);
      setStartYearNum(year);
    }
    setShowEnrollModal(true);
  };

  const handleEnrollSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quote) return;

    const finalNav = Math.round(Number(overrideNavAmount) || 0);
    if (finalNav <= 0) {
      toast.error("Entry NAV amount must be greater than zero.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await enrollMemberWithEntryNav({
        enrollmentType,
        existingMemberId: enrollmentType === "EXISTING_MEMBER" ? existingMemberId : undefined,
        name: enrollmentType === "NEW_MEMBER" ? newName : undefined,
        email: enrollmentType === "NEW_MEMBER" ? newEmail : undefined,
        accountNumber: enrollmentType === "NEW_MEMBER" ? newAccountNumber : undefined,
        phoneNumber: enrollmentType === "NEW_MEMBER" ? newPhone : undefined,
        password: enrollmentType === "NEW_MEMBER" ? newPassword : undefined,
        entryNavAmount: finalNav,
        valuationMode: mode,
        joiningMonth: monthStr,
        startingMonthlyDepositMonth: `${startMonthName || month} ${startYearNum || year}`,
        includeCurrentMonthDeposit,
        currentMonthDepositAmount: monthlyDepositAmount,
        admissionFee,
        remarks: enrollRemarks,
      });

      if (res.success && "data" in res && res.data) {
        toast.success(
          `Enrolled ${res.data.memberName} with Entry NAV ${formatRs(res.data.entryNavAmount)}! Monthly deposits begin ${res.data.startingMonthlyDepositMonth}.`
        );
        setShowEnrollModal(false);
        setNewName("");
        setNewEmail("");
        setNewAccountNumber("");
        setNewPhone("");
        setExistingMemberId("");
        setEnrollRemarks("");
        invalidateFinance();
      } else {
        toast.error(("error" in res && res.error) || "Failed to enroll member.");
      }
    } catch {
      toast.error("Unexpected error while enrolling member.");
    } finally {
      setSubmitting(false);
    }
  };

  // Itemized rows shared between UI table and Official Quote PDF
  const valuationRows = useMemo(() => {
    if (!upto || !quote) return [];
    const n = Math.max(1, activeMemberCount);
    const per = (val: number) => Math.round(val / n);
    const netAdvancePool = (upto.totalAdvancedPayment || 0) - (upto.totalCreditUsed || 0);
    const isFair = mode === "FAIR_MARKET";

    return [
      {
        label: "Monthly Savings Collection (Cumulative)",
        total: upto.totalApprovedAmount || 0,
        perMember: per(upto.totalApprovedAmount || 0),
        kind: "asset" as const,
        included: true,
      },
      {
        label: "Loan Interest Collected (Realized)",
        total: upto.totalLoanInterestPaid || 0,
        perMember: per(upto.totalLoanInterestPaid || 0),
        kind: "asset" as const,
        included: true,
      },
      {
        label: "Bank Interest Earned",
        total: upto.bankInterest || 0,
        perMember: per(upto.bankInterest || 0),
        kind: "asset" as const,
        included: true,
      },
      {
        label: "Delayed Fines & Loan Penalties",
        total: upto.totalDelayedFinePaid || 0,
        perMember: per(upto.totalDelayedFinePaid || 0),
        kind: "asset" as const,
        included: true,
      },
      {
        label: "Loan Service & Renewal Charges",
        total: upto.totalServiceChargePaid || 0,
        perMember: per(upto.totalServiceChargePaid || 0),
        kind: "asset" as const,
        included: true,
      },
      {
        label: "Prior Member Entry NAV Capital",
        total: upto.navCollection || 0,
        perMember: per(upto.navCollection || 0),
        kind: "asset" as const,
        included: true,
      },
      {
        label: "Miscellaneous Cooperative Income",
        total: upto.miscellaneous || 0,
        perMember: per(upto.miscellaneous || 0),
        kind: "asset" as const,
        included: true,
      },
      {
        label: "Net Member Advance Pool Held in Bank",
        total: netAdvancePool,
        perMember: per(netAdvancePool),
        kind: "asset" as const,
        included: true,
      },
      {
        label: "Accrued Interest on Active Loans (Receivable)",
        total: health?.totalAccruedInterestActive || 0,
        perMember: per(health?.totalAccruedInterestActive || 0),
        kind: "accrued" as const,
        included: isFair,
      },
      {
        label: "Unpaid Service / Renewal / Penalty Fees (Receivable)",
        total: health?.totalOutstandingFeesActive || 0,
        perMember: per(health?.totalOutstandingFeesActive || 0),
        kind: "accrued" as const,
        included: isFair,
      },
      {
        label: "Less: Member Advance Liability (Owed to Members)",
        total: -(health?.totalAdvancePaidActive || 0),
        perMember: -per(health?.totalAdvancePaidActive || 0),
        kind: "deduction" as const,
        included: true,
      },
      {
        label: "Less: Cumulative Bank Charges",
        total: -(upto.bankCharges || 0),
        perMember: -per(upto.bankCharges || 0),
        kind: "deduction" as const,
        included: true,
      },
      {
        label: "Less: Cumulative Operating Expenditure",
        total: -(upto.totalExpenditure || 0),
        perMember: -per(upto.totalExpenditure || 0),
        kind: "deduction" as const,
        included: true,
      },
    ];
  }, [upto, health, quote, activeMemberCount, mode]);

  const handleDownloadQuotePdf = async () => {
    if (!quote || !upto) return;
    const { default: jsPDF } = await import("jspdf");
    const { default: autoTable } = await import("jspdf-autotable");

    const doc = new jsPDF();
    const orgName = org?.name || "Hamro Bachat Cooperative";
    const modeTitle =
      mode === "FAIR_MARKET"
        ? "Full Fair-Market NAV (Zero-Dilution Basis)"
        : "Realized Cash-Only NAV (Excl. Accrued Receivables)";

    // Letterhead
    doc.setFontSize(16);
    doc.setTextColor(6, 95, 70);
    doc.text(orgName, 14, 16);

    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`OFFICIAL NEW MEMBER ENTRY NAV VALUATION QUOTE — ${monthStr}`, 14, 23);

    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Valuation Basis: ${modeTitle}  |  Active Equal Members: ${activeMemberCount}  |  Issued: ${formatNepaliDate(new Date())}`,
      14,
      29
    );

    // Highlight Summary Table
    autoTable(doc, {
      startY: 34,
      head: [["New Member Entry Deposit Summary", "Amount (NPR)"]],
      body: [
        [
          `Equal Share Entry NAV (Net Assets / ${activeMemberCount} members)`,
          formatRs(quote.baseEntryNav),
        ],
        [
          `   • Equivalent Base Savings Catch-Up Share`,
          formatRs(quote.perMemberBaseSavingsShare),
        ],
        [
          `   • Accumulated Cooperative Earnings & Reserve Share`,
          formatRs(quote.perMemberEarningsPremium),
        ],
        ...(quote.currentMonthDepositAddon > 0
          ? [
              [
                `Initial Monthly Savings Deposit (${monthStr})`,
                formatRs(quote.currentMonthDepositAddon),
              ],
            ]
          : []),
        ...(quote.admissionFee > 0
          ? [["One-Time Administrative Admission Fee", formatRs(quote.admissionFee)]]
          : []),
        ["TOTAL REQUIRED UPFRONT ENTRY DEPOSIT", formatRs(quote.totalRequiredDeposit)],
        [
          "Regular Monthly Savings Obligation Thereafter",
          `${formatRs(monthlyDepositAmount)} / month starting ${effectiveStartingMonthlyStr}`,
        ],
      ],
      headStyles: { fillColor: [5, 150, 105] },
      didParseCell: (hookData: any) => {
        if (
          hookData.section === "body" &&
          String(hookData.row.raw?.[0] || "").startsWith("TOTAL REQUIRED")
        ) {
          hookData.cell.styles.fontStyle = "bold";
          hookData.cell.styles.fillColor = [236, 253, 245];
          hookData.cell.styles.textColor = [6, 95, 70];
        }
      },
    });

    // Itemized Cooperative Valuation Table
    const y1 = (doc as any).lastAutoTable?.finalY || 100;
    const selectedNet =
      mode === "REALIZED_CASH" ? quote.realizedCashNetAssets : quote.fairMarketNetAssets;

    autoTable(doc, {
      startY: y1 + 8,
      head: [
        [
          "Cooperative Valuation Component",
          "Cooperative Total",
          `Per Member (÷ ${activeMemberCount})`,
          "Status",
        ],
      ],
      body: [
        ...valuationRows.map((r) => [
          r.label,
          formatRs(r.total),
          formatRs(r.perMember),
          r.included ? "Included" : "Excluded (Cash Basis)",
        ]),
        [
          "NET COOPERATIVE ASSETS (EQUAL MEMBER NAV)",
          formatRs(selectedNet),
          formatRs(quote.baseEntryNav),
          "0% Dilution",
        ],
      ],
      headStyles: { fillColor: [15, 23, 42] },
      styles: { fontSize: 8 },
      didParseCell: (hookData: any) => {
        if (
          hookData.section === "body" &&
          String(hookData.row.raw?.[0] || "").startsWith("NET COOPERATIVE")
        ) {
          hookData.cell.styles.fontStyle = "bold";
          hookData.cell.styles.fillColor = [241, 245, 249];
        }
      },
    });

    // Bank Payment Instructions & Signatures
    const y2 = (doc as any).lastAutoTable?.finalY || 220;
    const bankLine = org?.bankDetails?.bankName
      ? `Bank Deposit Account: ${org.bankDetails.bankName} — A/C Name: ${org.bankDetails.accountName || orgName} — A/C No: ${org.bankDetails.accountNo || "—"}`
      : "Contact cooperative treasurer for bank deposit details.";

    doc.setFontSize(8.5);
    doc.setTextColor(30, 41, 59);
    doc.text(bankLine, 14, Math.min(272, y2 + 10));
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Post-Join Verification: ${activeMemberCount} → ${quote.afterJoin.newTotalMembers} equal members | Post-Join Per-Member NAV: ${formatRs(quote.afterJoin.newPerMemberNav)} (Dilution: ${formatRs(quote.afterJoin.dilutionDelta)})`,
      14,
      Math.min(278, y2 + 16)
    );

    const sigY = Math.min(288, y2 + 28);
    doc.setDrawColor(148, 163, 184);
    doc.line(14, sigY, 68, sigY);
    doc.line(82, sigY, 136, sigY);
    doc.line(150, sigY, 196, sigY);
    doc.setFontSize(7.5);
    doc.text("Treasurer / Admin", 14, sigY + 4);
    doc.text("Chairperson Approval", 82, sigY + 4);
    doc.text("New Member Acceptance", 150, sigY + 4);

    doc.save(`Entry-NAV-Quote-${monthStr.replace(/\s+/g, "-")}.pdf`);
    toast.success("Official Entry NAV Quote PDF downloaded.");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Member Entry & Exit NAV"
        description="Calculate exact zero-dilution buy-in for new members joining or final settlement payout for members exiting the cooperative."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <NepaliMonthPicker
              month={month}
              year={year}
              baselineMonth={org?.financials?.initialOpeningMonth}
              baselineYear={org?.financials?.initialOpeningYear}
              onChange={(m, y) => {
                setMonth(m);
                setYear(y);
              }}
            />
            {sectionTab === "entry" && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadQuotePdf}
                  disabled={!quote || isLoading}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <FileDown className="w-4 h-4 text-emerald-600" />
                  Official Quote PDF
                </button>
                {isPrimaryAdmin && (
                  <button
                    type="button"
                    onClick={openEnrollModal}
                    disabled={!quote || isLoading}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    Enroll Member & Record NAV
                  </button>
                )}
              </>
            )}
          </div>
        }
      />

      {/* Entry NAV vs Exit Settlement Mode Tabs */}
      <div className="inline-flex p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs">
        <button
          type="button"
          onClick={() => setSectionTab("entry")}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            sectionTab === "entry"
              ? "bg-emerald-600 text-white shadow-2xs"
              : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          }`}
        >
          New Member Entry NAV (Join)
        </button>
        <button
          type="button"
          onClick={() => setSectionTab("exit")}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
            sectionTab === "exit"
              ? "bg-slate-900 dark:bg-emerald-600 text-white shadow-2xs"
              : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
          }`}
        >
          Member Exit Settlement (Leave)
        </button>
      </div>

      {isLoading ? (
        <TableSkeleton rows={6} />
      ) : !quote || !upto ? (
        <EmptyState
          title="Valuation data unavailable"
          description="Select an active Nepali fiscal month to compute the cooperative's Entry NAV."
        />
      ) : (
        <>
          {/* Valuation Method & Options Bar */}
          <div className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Valuation Method
                </p>
                <div className="inline-flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setMode("FAIR_MARKET")}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      mode === "FAIR_MARKET"
                        ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                        : "bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Full Fair-Market NAV (Recommended)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("REALIZED_CASH")}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      mode === "REALIZED_CASH"
                        ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100 shadow-xs"
                        : "bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    <Scale className="w-4 h-4" />
                    Realized Cash-Only NAV
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-500 uppercase mb-1">
                    Simulate New Members
                  </label>
                  <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden">
                    {[1, 2, 3, 5].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setNewMembersCount(cnt)}
                        className={`px-3 py-1.5 text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                          newMembersCount === cnt
                            ? "bg-emerald-600 text-white"
                            : "text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                        }`}
                      >
                        +{cnt}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="admission-fee-input"
                    className="block text-[11px] font-semibold text-slate-500 uppercase mb-1"
                  >
                    Admission Fee (Optional Rs.)
                  </label>
                  <input
                    id="admission-fee-input"
                    type="number"
                    min={0}
                    step={100}
                    value={admissionFee}
                    onChange={(e) => setAdmissionFee(Math.max(0, Number(e.target.value) || 0))}
                    className="w-36 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>

                <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer h-9">
                  <input
                    type="checkbox"
                    checked={includeCurrentMonthDeposit}
                    onChange={(e) => setIncludeCurrentMonthDeposit(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  Include {monthStr} Deposit (+{formatRs(monthlyDepositAmount)})
                </label>
              </div>
            </div>
          </div>

          {/* Hero Quote + Zero-Dilution Proof OR Exit Settlement Panel */}
          {sectionTab === "exit" ? (
            <MemberExitNavPanel
              organization={org}
              monthStr={monthStr}
              mode={mode}
              activeMemberCount={activeMemberCount}
              activeMembers={activeMembers as any[]}
              fairMarketNetAssets={quote.fairMarketNetAssets}
              realizedCashNetAssets={quote.realizedCashNetAssets}
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Hero Entry Deposit Card */}
            <div className="lg:col-span-7 p-6 rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-gradient-to-br from-emerald-50 via-white to-teal-50/40 dark:from-emerald-950/40 dark:via-slate-900 dark:to-slate-900 shadow-xs flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    Required Entry Deposit • {monthStr}
                  </span>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Basis: {activeMemberCount} active equal member
                    {activeMemberCount === 1 ? "" : "s"}
                  </span>
                </div>

                <p className="text-4xl sm:text-5xl font-extrabold text-slate-900 dark:text-white tracking-tight tabular-nums mt-4">
                  {formatRs(quote.totalRequiredDeposit)}
                </p>

                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                  Tell the prospective member to deposit{" "}
                  <strong className="text-emerald-700 dark:text-emerald-300">
                    {formatRs(quote.totalRequiredDeposit)}
                  </strong>{" "}
                  to become an equal co-owner of <strong>{org?.name || "the cooperative"}</strong>.
                  Their regular monthly savings of{" "}
                  <strong>{formatRs(monthlyDepositAmount)}/month</strong> will then begin from{" "}
                  <strong className="text-slate-900 dark:text-white">
                    {effectiveStartingMonthlyStr}
                  </strong>
                  .
                </p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-emerald-200/70 dark:border-emerald-500/20">
                <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-medium text-slate-500">Base Savings Share</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatRs(quote.perMemberBaseSavingsShare)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-medium text-slate-500">Earnings & Reserve</p>
                  <p
                    className={`text-sm font-bold tabular-nums mt-0.5 ${
                      quote.perMemberEarningsPremium >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {quote.perMemberEarningsPremium >= 0 ? "+" : ""}
                    {formatRs(quote.perMemberEarningsPremium)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-medium text-slate-500">Equal Entry NAV</p>
                  <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums mt-0.5">
                    {formatRs(quote.baseEntryNav)}
                  </p>
                </div>
                <div className="p-3 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800">
                  <p className="text-[11px] font-medium text-slate-500">Optional Add-Ons</p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatRs(quote.currentMonthDepositAddon + quote.admissionFee)}
                  </p>
                </div>
              </div>
            </div>

            {/* Before vs After Joining Zero-Dilution Proof */}
            <div className="lg:col-span-5 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    Before vs. After Joining Proof
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      quote.afterJoin.fairMarketDilutionDelta === 0
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
                    }`}
                  >
                    {quote.afterJoin.fairMarketDilutionDelta === 0
                      ? "0.00% Dilution"
                      : `${formatRs(quote.afterJoin.fairMarketDilutionDelta)} Fair-Market Δ`}
                  </span>
                </div>

                <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-500 uppercase text-[10px]">
                      <tr>
                        <th className="px-3 py-2 text-left font-semibold">Metric</th>
                        <th className="px-3 py-2 text-right font-semibold">Before</th>
                        <th className="px-3 py-2 text-right font-semibold">
                          After (+{quote.afterJoin.newMembersCount})
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      <tr>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                          Equal Members
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                          {activeMemberCount}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {quote.afterJoin.newTotalMembers}
                        </td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                          Net Cooperative Assets
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatRs(
                            mode === "REALIZED_CASH"
                              ? quote.realizedCashNetAssets
                              : quote.fairMarketNetAssets
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatRs(quote.afterJoin.newNetAssets)}
                        </td>
                      </tr>
                      <tr className="bg-emerald-50/50 dark:bg-emerald-500/5">
                        <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white">
                          Per-Member NAV
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatRs(quote.baseEntryNav)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                          {formatRs(quote.afterJoin.newPerMemberNav)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2">
                <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                {mode === "FAIR_MARKET" ? (
                  <span>
                    Because the new member buys in at the exact Fair-Market NAV (
                    <strong>{formatRs(quote.fairMarketEntryNav)}</strong>), every existing
                    member&apos;s equity remains completely unchanged.
                  </span>
                ) : (
                  <span>
                    Realized Cash NAV is{" "}
                    <strong>
                      {formatRs(quote.fairMarketEntryNav - quote.realizedCashEntryNav)}
                    </strong>{" "}
                    lower than Fair-Market NAV because it excludes{" "}
                    {formatRs(
                      (health?.totalAccruedInterestActive || 0) +
                        (health?.totalOutstandingFeesActive || 0)
                    )}{" "}
                    in uncollected loan interest &amp; fees.
                  </span>
                )}
              </div>
            </div>
          </div>
          )}

          {/* Where The Fund Currently Sits (Quick Cross-Check Strip) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Landmark className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Cash in Bank ({monthStr})
                </p>
                <p className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatRs(ledgerSummary?.closingBalance || 0)}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                <HandCoins className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Active Loans Principal
                </p>
                <p className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatRs(health?.totalActiveLoans || 0)}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Accrued Interest &amp; Fees
                </p>
                <p className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                  {formatRs(
                    (health?.totalAccruedInterestActive || 0) +
                      (health?.totalOutstandingFeesActive || 0)
                  )}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Users className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase text-slate-500">
                  Active Equal Members
                </p>
                <p className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
                  {activeMemberCount} Members
                </p>
              </div>
            </div>
          </div>

          {/* Complete Itemized Valuation Breakdown Table */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Itemized Cooperative Valuation Breakdown ({monthStr})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Matches your Official Financial Statement and Bank Ledger to the exact rupee.
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                  mode === "FAIR_MARKET"
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                    : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                }`}
              >
                {mode === "FAIR_MARKET" ? "Fair-Market Basis" : "Realized Cash Basis"}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-5 py-3 text-left font-semibold">Valuation Component</th>
                    <th className="px-5 py-3 text-right font-semibold">Cooperative Total</th>
                    <th className="px-5 py-3 text-right font-semibold">
                      Per-Member Share (÷ {activeMemberCount})
                    </th>
                    <th className="px-5 py-3 text-right font-semibold">Basis</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {valuationRows.map((row) => (
                    <tr
                      key={row.label}
                      className={
                        !row.included
                          ? "opacity-50 bg-slate-50/40 dark:bg-slate-950/30"
                          : "hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      }
                    >
                      <td className="px-5 py-3 font-medium text-slate-700 dark:text-slate-200">
                        <span className={!row.included ? "line-through" : ""}>{row.label}</span>
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-semibold tabular-nums ${
                          row.kind === "deduction"
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-900 dark:text-white"
                        }`}
                      >
                        {formatRs(row.total)}
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-semibold tabular-nums ${
                          row.kind === "deduction"
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        {formatRs(row.perMember)}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {row.included ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Included
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-slate-400">
                            Excluded (Cash Mode)
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-emerald-50/70 dark:bg-emerald-500/10 font-extrabold border-t-2 border-emerald-200 dark:border-emerald-500/30">
                    <td className="px-5 py-3.5 text-slate-900 dark:text-white">
                      Net Cooperative Assets &amp; Equal Member Entry NAV
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums text-slate-900 dark:text-white">
                      {formatRs(
                        mode === "REALIZED_CASH"
                          ? quote.realizedCashNetAssets
                          : quote.fairMarketNetAssets
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums text-emerald-700 dark:text-emerald-300 text-base">
                      {formatRs(quote.baseEntryNav)}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs text-emerald-700 dark:text-emerald-300">
                      Exact Buy-In
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Past Entry NAV Enrollments Log */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Recorded Member Entry NAV Contributions
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                All NAV buy-in capital entries booked into the cooperative&apos;s Bank Ledger.
              </p>
            </div>
            {recentNavEntries.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No individual Entry NAV contributions recorded yet. Use &ldquo;Enroll Member &amp;
                Record NAV&rdquo; when onboarding a new member.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-2.5 text-left font-semibold">Member</th>
                      <th className="px-5 py-2.5 text-left font-semibold">Joining Month</th>
                      <th className="px-5 py-2.5 text-left font-semibold">Date (BS)</th>
                      <th className="px-5 py-2.5 text-right font-semibold">NAV Amount</th>
                      <th className="px-5 py-2.5 text-left font-semibold">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {recentNavEntries.map((entry: any) => (
                      <tr key={entry._id}>
                        <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">
                          {entry.memberId?.name || "Cooperative Capital"}
                          {entry.memberId?.accountNumber && (
                            <span className="ml-1.5 text-xs text-slate-400">
                              #{entry.memberId.accountNumber}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-slate-600 dark:text-slate-300">
                          {entry.month}
                        </td>
                        <td className="px-5 py-3 text-slate-500 text-xs">
                          {formatNepaliDate(entry.date)}
                        </td>
                        <td className="px-5 py-3 text-right font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatRs(entry.amount)}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-500 max-w-xs truncate">
                          {entry.remarks || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Enroll Member & Record Entry NAV Modal */}
      {showEnrollModal && quote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs overflow-y-auto">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden my-6">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-emerald-600" />
                  Enroll Member &amp; Record Entry NAV
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Atomically records NAV capital, updates Bank Ledger, and sets monthly deposit start.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowEnrollModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEnrollSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
              {/* Switch: New Member vs Existing Member */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setEnrollmentType("NEW_MEMBER")}
                  className={`py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    enrollmentType === "NEW_MEMBER"
                      ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  Onboard Brand-New Member
                </button>
                <button
                  type="button"
                  onClick={() => setEnrollmentType("EXISTING_MEMBER")}
                  className={`py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                    enrollmentType === "EXISTING_MEMBER"
                      ? "bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-2xs"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  Enroll Existing Member
                </button>
              </div>

              {enrollmentType === "NEW_MEMBER" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Sita Sharma"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Account Number *
                    </label>
                    <input
                      type="text"
                      required
                      value={newAccountNumber}
                      onChange={(e) => setNewAccountNumber(e.target.value)}
                      placeholder="e.g. HB-026"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="member@example.com"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Phone Number
                    </label>
                    <input
                      type="text"
                      value={newPhone}
                      onChange={(e) => setNewPhone(e.target.value)}
                      placeholder="98XXXXXXXX"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Initial Login Password
                    </label>
                    <input
                      type="text"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Select Existing Member *
                  </label>
                  <MemberSearchPicker
                    members={activeMembers}
                    selectedId={existingMemberId}
                    onSelect={(m) => setExistingMemberId(m?._id || "")}
                    onlyActiveUsers={false}
                    placeholder="Search active member by name or account #..."
                  />
                </div>
              )}

              {/* Financial & Joining Schedule */}
              <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      Entry NAV Deposit (Rs.) *
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      value={overrideNavAmount}
                      onChange={(e) => setOverrideNavAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-white dark:bg-slate-950 text-sm font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      Regular Monthly Deposits Start From
                    </label>
                    <NepaliMonthPicker
                      month={startMonthName || month}
                      year={startYearNum || year}
                      onChange={(m, y) => {
                        setStartMonthName(m);
                        setStartYearNum(y);
                      }}
                    />
                  </div>
                </div>

                <p className="text-[11px] text-emerald-800 dark:text-emerald-200 leading-relaxed">
                  <strong>No False Past Dues:</strong> Setting monthly deposit start to{" "}
                  <strong>
                    {startMonthName || month} {startYearNum || year}
                  </strong>{" "}
                  ensures the member is never flagged as unpaid for historical months before joining.
                </p>

                <div className="pt-2 border-t border-emerald-200/70 dark:border-emerald-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 dark:text-slate-300">
                    Booking into <strong>{monthStr}</strong> ledger
                    {includeCurrentMonthDeposit
                      ? ` + ${formatRs(monthlyDepositAmount)} monthly`
                      : ""}
                    {admissionFee > 0 ? ` + ${formatRs(admissionFee)} fee` : ""}
                  </span>
                  <span className="font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    Total Cash Inflow:{" "}
                    {formatRs(
                      (Number(overrideNavAmount) || 0) +
                        (includeCurrentMonthDeposit ? monthlyDepositAmount : 0) +
                        admissionFee
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Remarks / Reference Note
                </label>
                <input
                  type="text"
                  value={enrollRemarks}
                  onChange={(e) => setEnrollRemarks(e.target.value)}
                  placeholder="e.g. Approved in committee meeting, deposited via ConnectIPS"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEnrollModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4" />
                  )}
                  {submitting ? "Recording Entry NAV..." : "Confirm Enrollment & Book NAV"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
