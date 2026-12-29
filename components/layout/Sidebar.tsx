"use client";

import { Suspense, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  LayoutDashboard,
  Building2,
  Users,
  Wallet,
  HandCoins,
  FileBarChart,
  Settings,
  LogOut,
  Bell,
  Landmark,
  ShieldCheck,
  TrendingUp,
  Calculator,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { useDepositsQuery } from "@/hooks/queries/useDashboardQueries";

interface SidebarProps {
  user: {
    id?: string;
    name?: string | null;
    email?: string | null;
    role?: string;
    organizationId?: string;
    organizationName?: string;
    isSecondaryAdmin?: boolean;
  };
  isOpen?: boolean;
  onClose?: () => void;
}

function SidebarNavList({
  user,
  collapsed,
  onClose,
}: {
  user: SidebarProps["user"];
  collapsed: boolean;
  onClose?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const isDev = user.role === "DEVELOPER";
  const isAdmin = user.role === "ADMIN" || Boolean(user.isSecondaryAdmin);
  const currentView = pathname === "/dashboard" ? searchParams.get("view") || "overview" : "";

  const { data: depositsMeta } = useDepositsQuery(
    { page: 1, limit: 1, status: "PENDING" },
    isAdmin && Boolean(user.organizationId)
  );
  const pendingDeposits = depositsMeta?.pendingCount || 0;

  const navItems = [
    { id: "overview", name: "Overview", path: "/dashboard", icon: LayoutDashboard, show: true },
    {
      id: "organizations",
      name: "Organizations",
      path: "/dashboard/organizations",
      icon: Building2,
      show: isDev,
    },
    { id: "users", name: "Members", path: "/dashboard/users", icon: Users, show: isDev || isAdmin },
    {
      id: "deposits",
      name: "Deposits",
      path: "/dashboard/deposits",
      icon: Wallet,
      show: isAdmin,
      badge: pendingDeposits > 0 ? pendingDeposits : undefined,
    },
    {
      id: "aggregations",
      name: "Aggregations",
      path: "/dashboard/deposits/aggregation",
      icon: TrendingUp,
      show: isAdmin,
    },
    { id: "loans", name: "Loans", path: "/dashboard/loans", icon: HandCoins, show: isAdmin },
    {
      id: "bank-ledger",
      name: "Bank Ledger",
      path: "/dashboard/bank-ledger",
      icon: Landmark,
      show: isAdmin,
    },
    {
      id: "external-funds",
      name: "External Funds",
      path: "/dashboard/external-funds",
      icon: ShieldCheck,
      show: user.role === "ADMIN",
    },
    {
      id: "nav-entry",
      name: "Member Entry NAV",
      path: "/dashboard/nav-entry",
      icon: Calculator,
      show: isAdmin,
    },
    { id: "reports", name: "Reports", path: "/dashboard/reports", icon: FileBarChart, show: isAdmin },
    {
      id: "notifications",
      name: "Notifications",
      path: "/dashboard/notifications",
      icon: Bell,
      show: isDev || isAdmin,
    },
    {
      id: "settings",
      name: "Settings",
      path: "/dashboard/settings",
      icon: Settings,
      show: isDev || isAdmin,
    },
  ].filter((item) => item.show);

  const navigate = (viewId: string) => {
    const target = viewId === "overview" ? "/dashboard" : `/dashboard?view=${viewId}`;
    router.push(target, { scroll: false });
    onClose?.();
  };

  return (
    <nav className="flex-1 min-h-0 overflow-y-auto px-2.5 py-3 space-y-1">
      {navItems.map((item) => {
        const isActive =
          pathname === "/dashboard" ? currentView === item.id : pathname === item.path;
        const Icon = item.icon;

        return (
          <button
            key={item.id}
            type="button"
            title={collapsed ? item.name : undefined}
            aria-label={item.name}
            onClick={() => navigate(item.id)}
            className={`relative w-full flex items-center ${
              collapsed ? "lg:justify-center lg:px-2" : "justify-between px-3"
            } gap-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
              isActive
                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 font-semibold"
                : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            <span className="flex items-center gap-3 min-w-0">
              <Icon className="w-4 h-4 shrink-0" />
              <span className={`truncate ${collapsed ? "lg:hidden" : ""}`}>{item.name}</span>
            </span>
            {item.badge !== undefined && (
              <>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 tabular-nums ${
                    collapsed ? "lg:hidden" : ""
                  }`}
                >
                  {item.badge}
                </span>
                {collapsed && (
                  <span className="hidden lg:flex absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-500" />
                )}
              </>
            )}
          </button>
        );
      })}
    </nav>
  );
}

export default function Sidebar({ user, isOpen, onClose }: SidebarProps) {
  const isDev = user.role === "DEVELOPER";
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (localStorage.getItem("hb-sidebar-collapsed") === "true") {
        setCollapsed(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("hb-sidebar-collapsed", String(next));
      } catch {
        // Ignore
      }
      return next;
    });
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-xs lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`no-print fixed lg:sticky lg:top-0 inset-y-0 left-0 z-50 w-64 ${
          collapsed ? "lg:w-[74px]" : "lg:w-64"
        } h-dvh lg:h-screen max-h-dvh lg:max-h-screen shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-all duration-200 ${
          isOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        {/* Brand + Collapse Toggle */}
        <div
          className={`h-16 ${
            collapsed ? "lg:px-2 lg:justify-center" : "px-4 justify-between"
          } px-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 shrink-0`}
        >
          <div className={`flex items-center gap-3 min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
            <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Landmark className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                Hamro <span className="text-emerald-600 dark:text-emerald-400">Bachat</span>
              </p>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
                {user.organizationName || (isDev ? "Platform Console" : "Cooperative")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={toggleCollapsed}
            title={collapsed ? "Expand sidebar" : "Minimize sidebar to icons"}
            aria-label={collapsed ? "Expand sidebar" : "Minimize sidebar"}
            className="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4 text-emerald-600" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <Suspense fallback={<div className="flex-1 p-4" />}>
          <SidebarNavList user={user} collapsed={collapsed} onClose={onClose} />
        </Suspense>

        {/* User Footer — Permanently Stuck at Bottom */}
        <div className="p-2.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <div
            className={`px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 mb-2 ${
              collapsed ? "lg:hidden" : ""
            }`}
          >
            <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
              {user.name || "User"}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {user.role === "ADMIN"
                ? "Primary Admin"
                : user.isSecondaryAdmin
                  ? "Secondary Admin"
                  : user.role}
            </p>
          </div>
          <button
            type="button"
            title="Sign Out"
            aria-label="Sign Out"
            onClick={() => signOut({ callbackUrl: "/login" })}
            className={`w-full flex items-center justify-center gap-2 ${
              collapsed ? "lg:px-2" : "px-3"
            } py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className={collapsed ? "lg:hidden" : ""}>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
