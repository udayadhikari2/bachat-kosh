"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  X,
  Bell,
  Check,
  CheckCheck,
  Trash2,
  Info,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Megaphone,
  User as UserIcon,
  ArrowUpRight,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useNotificationActions, useNotificationsQuery } from "@/hooks/queries/useDashboardQueries";

interface NotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string;
  role?: string;
}

export default function NotificationDrawer({ isOpen, onClose }: NotificationDrawerProps) {
  const router = useRouter();
  const { data, isLoading } = useNotificationsQuery(isOpen);
  const { markRead, markAllRead, dismiss } = useNotificationActions();
  const [filter, setFilter] = useState<"ALL" | "UNREAD" | "PERSONAL" | "BROADCAST">("ALL");

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const allNotifications = data?.data || [];
  const unreadCount = data?.unreadCount || 0;

  const notifications = allNotifications.filter((n: any) => {
    if (filter === "UNREAD") return !n.isRead;
    if (filter === "PERSONAL") return !n.isBroadcast;
    if (filter === "BROADCAST") return Boolean(n.isBroadcast);
    return true;
  });

  const getTypeIcon = (type: string) => {
    switch (type) {
      case "SUCCESS":
        return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />;
      case "WARNING":
        return <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />;
      default:
        return <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />;
    }
  };

  const handleOpenAction = (n: any) => {
    if (!n.isRead) markRead.mutate(n._id);
    if (n.actionUrl) {
      onClose();
      router.push(n.actionUrl);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-label="Notifications"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Notifications</h2>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 tabular-nums">
                {unreadCount} new
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllRead.mutate()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 cursor-pointer"
                title="Mark all as read"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark all read
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex gap-1.5 overflow-x-auto">
          {(
            [
              { id: "ALL", label: "All" },
              { id: "UNREAD", label: `Unread (${unreadCount})` },
              { id: "PERSONAL", label: "Personal" },
              { id: "BROADCAST", label: "Org Notices" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                filter === f.id
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {isLoading ? (
            <div className="py-16 flex flex-col items-center justify-center text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-emerald-600 mb-2" />
              <span className="text-xs">Loading notifications...</span>
            </div>
          ) : notifications.length === 0 ? (
            <div className="py-20 text-center">
              <Bell className="w-10 h-10 text-slate-300 dark:text-slate-700 mx-auto mb-3" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                You&apos;re all caught up
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Personal alerts, reminders, and cooperative notices appear here.
              </p>
            </div>
          ) : (
            notifications.map((n: any) => (
              <div
                key={n._id}
                className={`p-3.5 rounded-xl border transition-colors ${
                  n.isRead
                    ? "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-80"
                    : "bg-emerald-50/40 dark:bg-emerald-500/5 border-emerald-200 dark:border-emerald-500/30"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {getTypeIcon(n.type)}
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {n.title}
                    </h3>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {!n.isRead && (
                      <button
                        type="button"
                        onClick={() => markRead.mutate(n._id)}
                        aria-label="Mark as read"
                        title="Mark as read"
                        className="p-1 rounded-md text-emerald-600 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => dismiss.mutate(n._id)}
                      aria-label="Dismiss notification"
                      title="Dismiss"
                      className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {n.message}
                </p>

                <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md font-semibold ${
                        n.isBroadcast
                          ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {n.isBroadcast ? (
                        <>
                          <Megaphone className="w-3 h-3" /> Org Notice
                        </>
                      ) : (
                        <>
                          <UserIcon className="w-3 h-3" /> Personal
                        </>
                      )}
                    </span>
                    <span className="text-slate-400">
                      {n.createdAt
                        ? formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })
                        : ""}
                    </span>
                  </div>

                  {n.actionUrl && (
                    <button
                      type="button"
                      onClick={() => handleOpenAction(n)}
                      className="inline-flex items-center gap-0.5 font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      Open <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
