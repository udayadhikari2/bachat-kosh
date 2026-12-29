"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import toast from "react-hot-toast";
import { Send, Search, Users, Loader2, Check, BellRing, Mail, Sparkles } from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import { TableSkeleton } from "@/components/ui/Primitives";
import { useUsersQuery } from "@/hooks/queries/useDashboardQueries";
import { sendAutomatedOrgReminders, sendNotification } from "@/lib/actions/notification";

function NotificationsCenterInner() {
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const currentUser = session?.user as
    | { id?: string; role?: string; organizationId?: string }
    | undefined;
  const isDev = currentUser?.role === "DEVELOPER";

  const { data: users = [], isLoading } = useUsersQuery(
    isDev ? undefined : currentUser?.organizationId,
    Boolean(currentUser?.id)
  );

  const [mode, setMode] = useState<"broadcast" | "specific">("broadcast");
  const [targetRole, setTargetRole] = useState<"USER" | "ADMIN" | "ALL">("USER");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [type, setType] = useState<"INFO" | "WARNING" | "SUCCESS">("INFO");
  const [sendEmail, setSendEmail] = useState(true);
  const [isFestive, setIsFestive] = useState(false);
  const [sending, setSending] = useState(false);

  const OCCASION_TEMPLATES = [
    {
      label: "Dashain Greeting",
      title: "Happy Bijaya Dashami!",
      message:
        "Wishing you and your family abundant blessings, happiness, good health, and financial prosperity on the auspicious occasion of Bijaya Dashami!",
      type: "SUCCESS" as const,
      festive: true,
    },
    {
      label: "Tihar Greeting",
      title: "Happy Deepawali & Tihar!",
      message:
        "May the festival of lights illuminate your home with peace, joy, and lasting prosperity. Warm Tihar wishes from our entire cooperative family!",
      type: "SUCCESS" as const,
      festive: true,
    },
    {
      label: "Nepali New Year",
      title: "Happy Nepali New Year (Naya Barsa)!",
      message:
        "Wishing every member a joyful, healthy, and financially rewarding New Year ahead. Thank you for growing our community savings together!",
      type: "SUCCESS" as const,
      festive: true,
    },
    {
      label: "AGM Invitation",
      title: "Annual General Meeting (AGM) Invitation",
      message:
        "You are warmly invited to attend our Cooperative Annual General Meeting to review our annual audited financial report, NAV growth, and upcoming fiscal plans.",
      type: "INFO" as const,
      festive: false,
    },
  ];
  const [dispatchingAuto, setDispatchingAuto] = useState(false);

  const handleDispatchAutoReminders = async () => {
    setDispatchingAuto(true);
    try {
      const res = await sendAutomatedOrgReminders();
      if (!res.success) {
        toast.error(res.error || "Failed to send automated reminders");
        return;
      }
      toast.success(
        `Sent ${res.depositRemindersSent} private unpaid-deposit reminder(s) and ${res.loanRemindersSent} private loan-due reminder(s)!`
      );
    } finally {
      setDispatchingAuto(false);
    }
  };

  // Support deep-link ?recipientId=... from Members directory
  useEffect(() => {
    const rid = searchParams.get("recipientId");
    if (rid) {
      setMode("specific");
      setSelectedIds(new Set([rid]));
    }
  }, [searchParams]);

  // FIXED: Search & role filter now actually run for ADMIN (no premature return!)
  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u: any) => {
      if (u._id === currentUser?.id) return false;
      if (!isDev) {
        // Admins cannot target other primary admins, only org members & secondary admins
        if (u.role === "ADMIN" && !u.isSecondaryAdmin) return false;
      }
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (q) {
        const match =
          u.name?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.accountNumber?.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [users, currentUser?.id, isDev, roleFilter, search]);

  const toggleUser = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast.error("Title and message are required.");
      return;
    }
    if (mode === "specific" && selectedIds.size === 0) {
      toast.error("Select at least one recipient.");
      return;
    }

    setSending(true);
    try {
      const res = await sendNotification({
        recipientIds: mode === "specific" ? Array.from(selectedIds) : undefined,
        targetRole: mode === "broadcast" ? targetRole : undefined,
        title: title.trim(),
        message: message.trim(),
        type,
        sendEmail,
        isFestive,
      });

      if (!res.success) {
        toast.error(res.error || "Failed to send notification");
        return;
      }
      const es = "emailSummary" in res ? res.emailSummary : undefined;
      toast.success(
        es && sendEmail
          ? `Notification sent! Emails delivered: ${es.sentCount}${es.failedCount ? `, failed: ${es.failedCount}` : ""}.`
          : "Notification dispatched."
      );
      setTitle("");
      setMessage("");
      setIsFestive(false);
      setSelectedIds(new Set());
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications Center"
        description="Send organization-scoped announcements or private member reminders."
        actions={
          !isDev ? (
            <button
              type="button"
              onClick={handleDispatchAutoReminders}
              disabled={dispatchingAuto}
              className="h-9 px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {dispatchingAuto ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <BellRing className="w-4 h-4" />
              )}
              Send Unpaid &amp; Loan Due Reminders
            </button>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Composer */}
        <form
          onSubmit={handleSend}
          className="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-4 h-fit"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Compose Notice</h2>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setMode("broadcast")}
              className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === "broadcast"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-500"
              }`}
            >
              Role Broadcast
            </button>
            <button
              type="button"
              onClick={() => setMode("specific")}
              className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                mode === "specific"
                  ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                  : "text-slate-500"
              }`}
            >
              Specific ({selectedIds.size})
            </button>
          </div>

          {mode === "broadcast" && (
            <div>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
                Target Group (Your Organization)
              </label>
              <select
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value as typeof targetRole)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="USER">All Members</option>
                <option value="ADMIN">Administrators</option>
                <option value="ALL">Everyone in Organization</option>
              </select>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Notice Type
            </label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as typeof type)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            >
              <option value="INFO">General Information</option>
              <option value="SUCCESS">Confirmation / Success</option>
              <option value="WARNING">Reminder / Warning</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Monthly Deposit Reminder"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1">
              Message
            </label>
            <textarea
              rows={4}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your announcement clearly..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              Quick Special Occasion Templates
            </label>
            <div className="flex flex-wrap gap-1.5">
              {OCCASION_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.label}
                  type="button"
                  onClick={() => {
                    setTitle(tpl.title);
                    setMessage(tpl.message);
                    setType(tpl.type);
                    setIsFestive(tpl.festive);
                    setSendEmail(true);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 hover:border-emerald-400 text-[11px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50">
            <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer">
              <span className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-emerald-600" />
                Also Send via Email (Google SMTP)
              </span>
              <input
                type="checkbox"
                checked={sendEmail}
                onChange={(e) => setSendEmail(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600"
              />
            </label>
            {sendEmail && (
              <label className="flex items-center justify-between gap-2 text-[11px] text-slate-500 cursor-pointer">
                <span>Use Festive Celebration Email Layout</span>
                <input
                  type="checkbox"
                  checked={isFestive}
                  onChange={(e) => setIsFestive(e.target.checked)}
                  className="rounded border-slate-300 text-amber-500"
                />
              </label>
            )}
          </div>

          <button
            type="submit"
            disabled={sending}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {sendEmail ? "Send In-App + Email" : "Send Notification"}
          </button>
        </form>

        {/* Recipient Selector */}
        <div className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-600" />
              Recipients ({filteredUsers.length})
            </h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search member..."
                  className="h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm w-48"
                />
              </div>
              <select
                aria-label="Filter role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
              >
                <option value="ALL">All Roles</option>
                <option value="USER">Members</option>
                {isDev && <option value="ADMIN">Admins</option>}
              </select>
            </div>
          </div>

          {isLoading ? (
            <TableSkeleton rows={5} />
          ) : (
            <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
              {filteredUsers.map((u: any) => {
                const checked = selectedIds.has(u._id);
                return (
                  <button
                    key={u._id}
                    type="button"
                    onClick={() => {
                      setMode("specific");
                      toggleUser(u._id);
                    }}
                    className={`w-full px-4 py-3 flex items-center justify-between text-left transition-colors cursor-pointer ${
                      checked
                        ? "bg-emerald-50/70 dark:bg-emerald-500/10"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    }`}
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {u.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        #{u.accountNumber || "N/A"} • {u.email}
                      </p>
                    </div>
                    <div
                      className={`w-5 h-5 rounded-md border flex items-center justify-center ${
                        checked
                          ? "bg-emerald-600 border-emerald-600 text-white"
                          : "border-slate-300 dark:border-slate-600"
                      }`}
                    >
                      {checked && <Check className="w-3.5 h-3.5" />}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function NotificationsPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={5} />}>
      <NotificationsCenterInner />
    </Suspense>
  );
}
