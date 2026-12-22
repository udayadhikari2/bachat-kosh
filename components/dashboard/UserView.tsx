"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeftRight, RefreshCw, Users } from "lucide-react";
import MemberHomeTab from "./member/MemberHomeTab";
import MemberDepositTab from "./member/MemberDepositTab";
import MemberLoansTab from "./member/MemberLoansTab";
import MemberReportsTab from "./member/MemberReportsTab";
import MemberSettingsTab from "./member/MemberSettingsTab";
import SubmitDepositForm, { type SwitchableAccount } from "./SubmitDepositForm";
import { TableSkeleton, formatRs } from "@/components/ui/Primitives";
import {
  useInvalidateFinance,
  useMemberDashboardQuery,
} from "@/hooks/queries/useDashboardQueries";

function UserViewInner() {
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const sessionUser = session?.user as
    | {
        id?: string;
        name?: string;
        accountNumber?: string;
        organizationId?: string;
        isMinor?: boolean;
      }
    | undefined;

  const activeTab = searchParams.get("tab") || "home";
  const [activeUserId, setActiveUserId] = useState<string>("");
  const [depositModalOpen, setDepositModalOpen] = useState(false);
  const [depositDefaultMonth, setDepositDefaultMonth] = useState<string | undefined>(undefined);

  // Only initialize once so browser tab-focus session refreshes never reset a switched family profile
  useEffect(() => {
    if (!activeUserId && sessionUser?.id) {
      setActiveUserId(sessionUser.id);
    }
  }, [activeUserId, sessionUser?.id]);

  const effectiveUserId = activeUserId || sessionUser?.id;

  // Keep primary user's data cached so the global linked-account switcher stays visible on every profile!
  const { data: primaryData } = useMemberDashboardQuery(
    sessionUser?.id,
    Boolean(sessionUser?.id)
  );
  const { data, isLoading, isError, refetch } = useMemberDashboardQuery(
    effectiveUserId,
    Boolean(effectiveUserId)
  );
  const invalidateFinance = useInvalidateFinance();

  const switchableAccounts = useMemo<SwitchableAccount[]>(() => {
    if (sessionUser?.isMinor) return [];
    const primaryUser = primaryData?.user;
    if (!primaryUser?._id) return [];

    const list: SwitchableAccount[] = [
      {
        _id: primaryUser._id,
        name: primaryUser.name,
        accountNumber: primaryUser.accountNumber,
        advanceBalance: primaryUser.advanceBalance,
        profileImage: primaryUser.profileImage,
        relationship: "My Account",
      },
    ];

    for (const f of primaryUser.familyMembers || []) {
      const m = f.memberId;
      if (!m?._id) continue;
      if (!m.isMinor && !m.allowFamilySwitch) continue;
      if (list.some((x) => x._id === m._id)) continue;
      list.push({
        _id: m._id,
        name: m.name,
        accountNumber: m.accountNumber,
        advanceBalance: m.advanceBalance,
        profileImage: m.profileImage,
        isMinor: m.isMinor,
        allowFamilySwitch: m.allowFamilySwitch,
        relationship: f.relationship || (m.isMinor ? "Minor" : "Family"),
      });
    }
    return list;
  }, [primaryData?.user, sessionUser?.isMinor]);

  const isSwitchedProfile = Boolean(
    sessionUser?.id && activeUserId && activeUserId !== sessionUser.id
  );

  const openDepositModal = (month?: string) => {
    setDepositDefaultMonth(month);
    setDepositModalOpen(true);
  };

  if (isLoading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
        <TableSkeleton rows={4} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="max-w-md mx-auto mt-12 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          Unable to load your dashboard
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Please check your connection and try again.
        </p>
        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-semibold cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Persistent Global Linked Account Switcher (Visible on every tab whenever linked accounts exist!) */}
      {switchableAccounts.length > 1 && (
        <div className="no-print rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 shrink-0">
            <Users className="w-4 h-4 text-emerald-600" />
            <span>Linked Accounts:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 flex-1">
            {switchableAccounts.map((acc) => {
              const active = effectiveUserId === acc._id;
              return (
                <button
                  key={acc._id}
                  type="button"
                  onClick={() => setActiveUserId(acc._id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                    active
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                      : "bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-400"
                  }`}
                >
                  <span className="truncate max-w-[140px]">{acc.name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    {acc.relationship}
                  </span>
                </button>
              );
            })}
          </div>
          {isSwitchedProfile && sessionUser?.id && (
            <button
              type="button"
              onClick={() => setActiveUserId(sessionUser.id!)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Back to Mine
            </button>
          )}
        </div>
      )}

      {isSwitchedProfile && (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 text-xs text-indigo-900 dark:text-indigo-200">
          <span>
            Acting on linked profile: <strong>{data.user?.name}</strong> (#
            {data.user?.accountNumber}) • Advance Credit:{" "}
            <strong className="tabular-nums">{formatRs(data.user?.advanceBalance || 0)}</strong>
          </span>
        </div>
      )}

      {activeTab === "home" && (
        <MemberHomeTab
          memberData={data}
          organization={data.organization}
          onOpenDeposit={openDepositModal}
        />
      )}

      {activeTab === "deposit" && (
        <MemberDepositTab
          memberData={data}
          organization={data.organization}
          onOpenDeposit={openDepositModal}
          onRefresh={invalidateFinance}
        />
      )}

      {activeTab === "loans" && (
        <MemberLoansTab
          memberData={data}
          organization={data.organization}
          onRefresh={invalidateFinance}
        />
      )}

      {activeTab === "reports" && (
        <MemberReportsTab
          activeUserId={effectiveUserId || ""}
          organization={data.organization}
        />
      )}

      {activeTab === "settings" && (
        <MemberSettingsTab
          memberData={data}
          activeUserId={effectiveUserId || ""}
          onSwitchAccount={(uid) => setActiveUserId(uid)}
          onRefresh={invalidateFinance}
        />
      )}

      {depositModalOpen && (
        <SubmitDepositForm
          open={depositModalOpen}
          memberData={data}
          organization={data.organization}
          linkedAccounts={switchableAccounts}
          defaultMonth={depositDefaultMonth}
          onClose={() => setDepositModalOpen(false)}
          onSuccess={() => {
            setDepositModalOpen(false);
            invalidateFinance();
          }}
        />
      )}
    </div>
  );
}

export default function UserView() {
  return (
    <Suspense fallback={<TableSkeleton rows={4} />}>
      <UserViewInner />
    </Suspense>
  );
}
