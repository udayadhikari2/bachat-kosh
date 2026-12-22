"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import DeveloperView from "./DeveloperView";
import OrganizationsPage from "@/app/dashboard/organizations/page";
import UsersPage from "@/app/dashboard/users/page";
import NotificationsPage from "@/app/dashboard/notifications/page";
import SettingsPage from "@/app/dashboard/settings/page";
import { TableSkeleton } from "@/components/ui/Primitives";

function DeveloperWorkspaceInner() {
  const searchParams = useSearchParams();
  const view = searchParams.get("view") || "overview";

  switch (view) {
    case "organizations":
      return <OrganizationsPage />;
    case "users":
      return <UsersPage />;
    case "notifications":
      return <NotificationsPage />;
    case "settings":
      return <SettingsPage />;
    default:
      return <DeveloperView />;
  }
}

export default function DeveloperWorkspace() {
  return (
    <Suspense fallback={<TableSkeleton rows={6} />}>
      <DeveloperWorkspaceInner />
    </Suspense>
  );
}
