"use client";

import { Suspense, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Menu, Bell, Home, Wallet, HandCoins, FileBarChart, Settings, Landmark } from "lucide-react";
import Sidebar from "./Sidebar";
import NotificationDrawer from "@/components/dashboard/NotificationDrawer";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { useNotificationsQuery } from "@/hooks/queries/useDashboardQueries";

interface ShellUser {
  id?: string;
  name?: string | null;
  nickname?: string | null;
  email?: string | null;
  role?: string;
  organizationId?: string;
  organizationName?: string;
  isSecondaryAdmin?: boolean;
  profileImage?: string;
}

const MEMBER_TABS = [
  { id: "home", label: "Home", icon: Home },
  { id: "deposit", label: "Deposits", icon: Wallet },
  { id: "loans", label: "Loans", icon: HandCoins },
  { id: "reports", label: "Reports", icon: FileBarChart },
  { id: "settings", label: "Settings", icon: Settings },
] as const;

function MemberNavigation({ variant }: { variant: "desktop" | "mobile" }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentTab = pathname === "/dashboard" ? searchParams.get("tab") || "home" : "";

  const goTab = (tabId: string) => {
    router.push(`/dashboard?tab=${tabId}`);
  };

  if (variant === "desktop") {
    return (
      <nav className="hidden md:flex items-center gap-1">
        {MEMBER_TABS.map((t) => {
          const Icon = t.icon;
          const active = currentTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => goTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 font-semibold"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </nav>
    );
  }

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 pb-[env(safe-area-inset-bottom)]">
      <div className="grid grid-cols-5 h-16">
        {MEMBER_TABS.map((t) => {
          const Icon = t.icon;
          const active = currentTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => goTab(t.id)}
              className={`flex flex-col items-center justify-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? "text-emerald-600 dark:text-emerald-400 font-semibold"
                  : "text-slate-500 dark:text-slate-400"
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export default function DashboardShell({
  user,
  children,
}: {
  user: ShellUser;
  children: React.ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const { data: notifData } = useNotificationsQuery(Boolean(user?.id));
  const unreadCount = notifData?.unreadCount || 0;

  const isMemberOnly = user.role === "USER" && !user.isSecondaryAdmin;

  if (isMemberOnly) {
    const displayName = user.nickname || (user.name ? user.name.split(" ")[0] : "Member");

    return (
      <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
        {/* Responsive Member Header (Desktop top-nav + Mobile compact header) */}
        <header className="no-print sticky top-0 z-30 h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0">
                <Landmark className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white leading-tight truncate">
                  Hamro <span className="text-emerald-600 dark:text-emerald-400">Bachat</span>
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {user.organizationName || `Hi, ${displayName}`}
                </p>
              </div>
            </div>

            <Suspense fallback={null}>
              <MemberNavigation variant="desktop" />
            </Suspense>

            <div className="flex items-center gap-2">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => setNotifOpen(true)}
                aria-label="Open notifications"
                className="relative inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </header>

        {/* Responsive Main Content (full spacious width on desktop, clean mobile padding) */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-10">
          {children}
        </main>

        <Suspense fallback={null}>
          <MemberNavigation variant="mobile" />
        </Suspense>

        <NotificationDrawer isOpen={notifOpen} onClose={() => setNotifOpen(false)} />
      </div>
    );
  }

  // Admin / Secondary Admin / Developer Shell
  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <Sidebar user={user} isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="no-print sticky top-0 z-30 h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                {user.organizationName || "Platform Administration"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 hidden sm:block truncate">
                Welcome back, {user.name || "Administrator"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Open notifications"
              className="relative inline-flex items-center justify-center w-9 h-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>

      <NotificationDrawer isOpen={notifOpen} onClose={() => setNotifOpen(false)} />
    </div>
  );
}
