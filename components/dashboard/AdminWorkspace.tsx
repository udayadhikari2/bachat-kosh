"use client";

import { Suspense } from "react";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import AdminView from "./AdminView";
import DepositsPage from "@/app/dashboard/deposits/page";
import AggregationsPage from "@/app/dashboard/deposits/aggregation/page";
import LoansPage from "@/app/dashboard/loans/page";
import BankLedgerPage from "@/app/dashboard/bank-ledger/page";
import ExternalFundsPage from "@/app/dashboard/external-funds/page";
import NavEntryPage from "@/app/dashboard/nav-entry/page";
import ReportsPage from "@/app/dashboard/reports/page";
import UsersPage from "@/app/dashboard/users/page";
import NotificationsPage from "@/app/dashboard/notifications/page";
import SettingsPage from "@/app/dashboard/settings/page";
import { TableSkeleton } from "@/components/ui/Primitives";
import { usePrefetchAdminWorkspace } from "@/hooks/queries/useDashboardQueries";

function AdminWorkspaceInner() {
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const user = session?.user as { organizationId?: string; role?: string } | undefined;
  const view = searchParams.get("view") || "overview";

  // Silently warms Deposits, Loans, Ledger & Users right after mount so first click is 0ms instant!
  usePrefetchAdminWorkspace(user?.organizationId, Boolean(user?.organizationId));

  switch (view) {
    case "deposits":
      return <DepositsPage />;
    case "aggregations":
      return <AggregationsPage />;
    case "loans":
      return <LoansPage />;
    case "bank-ledger":
      return <BankLedgerPage />;
    case "external-funds":
      return <ExternalFundsPage />;
    case "nav-entry":
      return <NavEntryPage />;
    case "reports":
      return <ReportsPage />;
    case "users":
      return <UsersPage />;
    case "notifications":
      return <NotificationsPage />;
    case "settings":
      return <SettingsPage />;
    default:
      return <AdminView />;
  }
}

export default function AdminWorkspace() {
  return (
    <Suspense fallback={<TableSkeleton rows={6} />}>
      <AdminWorkspaceInner />
    </Suspense>
  );
}
