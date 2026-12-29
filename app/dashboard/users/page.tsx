"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  UserPlus,
  Search,
  Bell,
  Power,
  Trash2,
  Download,
  Upload,
  Edit3,
  Loader2,
  Shield,
  Wallet,
  Eye,
  Users,
  Calculator,
} from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import AdvanceAdjustModal from "@/components/dashboard/AdvanceAdjustModal";
import Member360Drawer from "@/components/dashboard/Member360Drawer";
import ImportMembersModal from "@/components/dashboard/ImportMembersModal";
import { StatusBadge, TableSkeleton, EmptyState, formatRs } from "@/components/ui/Primitives";
import { PaginationBar } from "@/components/ui/PaginationBar";
import { AppModal } from "@/components/ui/Modal";
import { ConfirmPasswordModal } from "@/components/ui/ConfirmPasswordModal";
import {
  useInvalidateFinance,
  useOrganizationsQuery,
  useUsersQuery,
} from "@/hooks/queries/useDashboardQueries";
import { createUser, deleteUser, toggleUserStatus, updateUser } from "@/lib/actions/user";

export default function UsersPage() {
  const { data: session } = useSession();
  const actor = session?.user as { role?: string; organizationId?: string } | undefined;
  const isDev = actor?.role === "DEVELOPER";
  const isPrimaryAdmin = actor?.role === "ADMIN" || isDev;

  const [selectedOrgId, setSelectedOrgId] = useState<string>("");
  const { data: orgsData } = useOrganizationsQuery(isDev);
  const organizations = orgsData?.organizations || [];

  const effectiveOrgQuery = isDev ? selectedOrgId || undefined : actor?.organizationId;
  const { data: users = [], isLoading } = useUsersQuery(effectiveOrgQuery, Boolean(actor));
  const invalidateFinance = useInvalidateFinance();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "DISABLED">("ALL");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(30);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<any | null>(null);
  const [profile360Id, setProfile360Id] = useState<string | null>(null);
  const [adjustMember, setAdjustMember] = useState<any | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [profileFile, setProfileFile] = useState<File | null>(null);
  const [idDocFile, setIdDocFile] = useState<File | null>(null);

  const [form, setForm] = useState({
    name: "",
    nickname: "",
    email: "",
    accountNumber: "",
    phoneNumber: "",
    committeeRole: "Sadasya",
    gender: "Male",
    isLoanApprover: false,
    isSecondaryAdmin: false,
    isMinor: false,
    guardianId: "",
    dateOfBirth: "",
    password: "",
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u: any) => {
      if (statusFilter === "ACTIVE" && !u.isActive) return false;
      if (statusFilter === "DISABLED" && u.isActive) return false;
      if (q) {
        return (
          u.name?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.accountNumber?.toLowerCase().includes(q) ||
          u.phoneNumber?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [users, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedUsers = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );

  const openCreate = () => {
    setEditingUser(null);
    setForm({
      name: "",
      nickname: "",
      email: "",
      accountNumber: "",
      phoneNumber: "",
      committeeRole: "Sadasya",
      gender: "Male",
      isLoanApprover: false,
      isSecondaryAdmin: false,
      isMinor: false,
      guardianId: "",
      dateOfBirth: "",
      password: "",
    });
    setProfileFile(null);
    setIdDocFile(null);
    setFormOpen(true);
  };

  const openEdit = (u: any) => {
    setEditingUser(u);
    setForm({
      name: u.name || "",
      nickname: u.nickname || "",
      email: u.email || "",
      accountNumber: u.accountNumber || "",
      phoneNumber: u.phoneNumber || "",
      committeeRole: u.committeeRole || "Sadasya",
      gender: u.gender || "Male",
      isLoanApprover: Boolean(u.isLoanApprover),
      isSecondaryAdmin: Boolean(u.isSecondaryAdmin),
      isMinor: Boolean(u.isMinor),
      guardianId: u.guardianId ? String(u.guardianId?._id || u.guardianId) : "",
      dateOfBirth: u.dateOfBirth ? new Date(u.dateOfBirth).toISOString().slice(0, 10) : "",
      password: "",
    });
    setProfileFile(null);
    setIdDocFile(null);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append("name", form.name.trim());
      fd.append("nickname", form.nickname.trim());
      fd.append("email", form.email.trim());
      fd.append("accountNumber", form.accountNumber.trim());
      fd.append("phoneNumber", form.phoneNumber.trim());
      fd.append("committeeRole", form.committeeRole);
      fd.append("gender", form.gender);
      fd.append("isLoanApprover", String(form.isLoanApprover));
      fd.append("isSecondaryAdmin", String(form.isSecondaryAdmin));
      fd.append("isMinor", String(form.isMinor));
      if (form.isMinor && form.guardianId) fd.append("guardianId", form.guardianId);
      if (form.dateOfBirth) fd.append("dateOfBirth", form.dateOfBirth);
      if (form.password) fd.append("password", form.password);
      const targetOrgId = isDev ? selectedOrgId || actor?.organizationId : actor?.organizationId;
      if (targetOrgId) fd.append("organizationId", targetOrgId);
      if (profileFile) fd.append("profileImage", profileFile);
      if (idDocFile) fd.append("identityDocument", idDocFile);

      const res = editingUser ? await updateUser(editingUser._id, fd) : await createUser(fd);
      if (!res.success) {
        toast.error(res.error || "Save failed");
        return;
      }
      toast.success(editingUser ? "Member updated." : "Member created.");
      setFormOpen(false);
      invalidateFinance();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (u: any) => {
    const res = await toggleUserStatus(u._id, u.isActive);
    if (!res.success) {
      toast.error(res.error || "Failed to update status");
      return;
    }
    toast.success(`${u.name} is now ${u.isActive ? "disabled" : "active"}.`);
    invalidateFinance();
  };

  const handleExport = async () => {
    const XLSX = await import("xlsx");
    const rows = filtered.map((u: any) => ({
      Name: u.name,
      "Account #": u.accountNumber,
      Email: u.email,
      Phone: u.phoneNumber || "",
      Role: u.role,
      Committee: u.committeeRole || "",
      "Advance Balance": u.advanceBalance || 0,
      Status: u.isActive ? "ACTIVE" : "DISABLED",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Members");
    XLSX.writeFile(wb, "members-directory.xlsx");
    toast.success("Member directory exported.");
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members Directory"
        description="Manage cooperative members, committee roles, loan approvers, and account access."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isPrimaryAdmin && (
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                Import Excel
              </button>
            )}
            <button
              type="button"
              onClick={handleExport}
              disabled={filtered.length === 0}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Export
            </button>
            <Link
              href="/dashboard?view=nav-entry"
              className="h-9 px-3.5 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 text-sm font-semibold inline-flex items-center gap-1.5"
            >
              <Calculator className="w-4 h-4" />
              Entry NAV
            </Link>
            <button
              type="button"
              onClick={openCreate}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Add Member
            </button>
          </div>
        }
      />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit">
            {(["ALL", "ACTIVE", "DISABLED"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                  statusFilter === s
                    ? "bg-emerald-600 text-white"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {isDev && organizations.length > 0 && (
            <select
              aria-label="Filter by organization"
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
            >
              <option value="">All Organizations</option>
              {organizations.map((org: any) => (
                <option key={org._id} value={org._id}>
                  {org.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, email, account #..."
            className="w-full h-9 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        {isLoading ? (
          <TableSkeleton rows={6} />
        ) : filtered.length === 0 ? (
          <EmptyState title="No members found" description="Try adjusting your search or filter." />
        ) : (
          <>
            {/* Mobile Responsive Member Cards */}
            <div className="md:hidden divide-y divide-slate-200 dark:divide-slate-800">
              {paginatedUsers.map((u: any) => (
                <div key={u._id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setProfile360Id(u._id)}
                      className="flex items-center gap-3 text-left min-w-0 cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center overflow-hidden shrink-0">
                        {u.profileImage ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={u.profileImage} alt={u.name} className="w-full h-full object-cover" />
                        ) : (
                          (u.name || "?").charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {u.name}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          #{u.accountNumber} • {u.email}
                        </p>
                      </div>
                    </button>
                    <StatusBadge status={u.isActive ? "ACTIVE" : "DELETED"} />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500">
                      Advance:{" "}
                      <strong className="text-slate-900 dark:text-white tabular-nums">
                        {formatRs(u.advanceBalance || 0)}
                      </strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setProfile360Id(u._id)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold cursor-pointer"
                      >
                        360° Profile
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <th className="px-4 py-3">Member</th>
                    <th className="px-4 py-3">Access &amp; Committee</th>
                    <th className="px-4 py-3 text-right">Advance Wallet</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {paginatedUsers.map((u: any) => (
                    <tr key={u._id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => setProfile360Id(u._id)}
                          className="flex items-center gap-3 text-left group cursor-pointer"
                        >
                          <div className="w-9 h-9 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-center overflow-hidden shrink-0">
                            {u.profileImage ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={u.profileImage} alt={u.name} className="w-full h-full object-cover" />
                            ) : (
                              (u.name || "?").charAt(0).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 truncate transition-colors">
                              {u.name}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              #{u.accountNumber} • {u.email}
                              {(u.familyMembers?.length || 0) > 0 && (
                                <span className="inline-flex items-center gap-0.5 ml-1.5 text-indigo-600 dark:text-indigo-400 font-medium">
                                  • <Users className="w-3 h-3 inline" /> {u.familyMembers.length}
                                </span>
                              )}
                            </p>
                          </div>
                        </button>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <div className="flex flex-wrap gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-semibold">
                            {u.role}
                          </span>
                          {u.isSecondaryAdmin && (
                            <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 font-semibold">
                              Sec. Admin
                            </span>
                          )}
                          {u.isLoanApprover && (
                            <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 font-semibold">
                              Approver
                            </span>
                          )}
                          {u.committeeRole && (
                            <span className="text-slate-500 py-0.5">{u.committeeRole}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums font-semibold">
                        {formatRs(u.advanceBalance || 0)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={u.isActive ? "ACTIVE" : "DELETED"} />
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setProfile360Id(u._id)}
                            title="View 360° Member Profile & Relations"
                            className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <Link
                            href={`/dashboard?view=notifications&recipientId=${u._id}`}
                            title="Send Notification"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/15"
                          >
                            <Bell className="w-4 h-4" />
                          </Link>
                          {isPrimaryAdmin && u.role === "USER" && (
                            <button
                              type="button"
                              onClick={() => setAdjustMember(u)}
                              title="Adjust Advance Wallet (Non-Ledger)"
                              className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 cursor-pointer"
                            >
                              <Wallet className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            title="Edit Member"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          {isPrimaryAdmin && u.role !== "DEVELOPER" && (
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(u)}
                              title={u.isActive ? "Disable Account" : "Activate Account"}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/15 cursor-pointer"
                            >
                              <Power className="w-4 h-4" />
                            </button>
                          )}
                          {isDev && u.role !== "DEVELOPER" && (
                            <button
                              type="button"
                              onClick={() => setDeleteId(u._id)}
                              title="Delete (Developer Only)"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filtered.length > 0 && (
              <PaginationBar
                currentPage={safePage}
                totalPages={totalPages}
                totalItems={filtered.length}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            )}
          </>
        )}
      </div>

      {/* Add / Edit Member Modal */}
      <AppModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingUser ? `Edit Member — ${editingUser.name}` : "Onboard New Member"}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">Full Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Account Number</label>
              <input
                type="text"
                required
                value={form.accountNumber}
                onChange={(e) => setForm({ ...form, accountNumber: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Email</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Phone</label>
              <input
                type="text"
                value={form.phoneNumber}
                onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Committee Role</label>
              <select
                value={form.committeeRole}
                onChange={(e) => setForm({ ...form, committeeRole: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              >
                <option value="Sadasya">Sadasya</option>
                <option value="Sachib">Sachib</option>
                <option value="Upadhyaksha">Upadhyaksha</option>
                <option value="Adhyaksha">Adhyaksha</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                {editingUser ? "Reset Password (optional)" : "Initial Password (min 8 chars)"}
              </label>
              <input
                type="password"
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder={editingUser ? "Leave blank to keep current" : "Default: User@123"}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">
                Date of Birth (for Auto Birthday Wishes)
              </label>
              <input
                type="date"
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Profile Photo (Optional)
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setProfileFile(e.target.files?.[0] || null)}
                className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-emerald-50 dark:file:bg-emerald-500/15 file:text-emerald-700 dark:file:text-emerald-300 file:font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                Citizenship / ID Document (Optional)
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setIdDocFile(e.target.files?.[0] || null)}
                className="w-full text-xs file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-blue-50 dark:file:bg-blue-500/15 file:text-blue-700 dark:file:text-blue-300 file:font-semibold"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.isLoanApprover}
                onChange={(e) => setForm({ ...form, isLoanApprover: e.target.checked })}
                className="rounded border-slate-300 text-emerald-600"
              />
              <Shield className="w-4 h-4 text-blue-500" />
              Loan Approver
            </label>
            {isPrimaryAdmin && (
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isSecondaryAdmin}
                  onChange={(e) => setForm({ ...form, isSecondaryAdmin: e.target.checked })}
                  className="rounded border-slate-300 text-indigo-600"
                />
                Secondary Admin
              </label>
            )}
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={form.isMinor}
                onChange={(e) => setForm({ ...form, isMinor: e.target.checked })}
                className="rounded border-slate-300 text-emerald-600"
              />
              Minor Account (Switch via Parent)
            </label>
          </div>

          {form.isMinor && (
            <div className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/10 space-y-2">
              <label className="block text-xs font-bold text-indigo-900 dark:text-indigo-200">
                Parent / Guardian Major Account
              </label>
              <select
                value={form.guardianId}
                onChange={(e) => {
                  const gid = e.target.value;
                  const parent = users.find((u: any) => u._id === gid);
                  setForm((f) => ({
                    ...f,
                    guardianId: gid,
                    email: parent?.email ? parent.email : f.email,
                  }));
                }}
                className="w-full px-3 py-2 rounded-xl border border-indigo-200 dark:border-indigo-500/40 bg-white dark:bg-slate-950 text-xs"
              >
                <option value="">-- Select Parent / Guardian --</option>
                {users
                  .filter((u: any) => !u.isMinor && u._id !== editingUser?._id)
                  .map((u: any) => (
                    <option key={u._id} value={u._id}>
                      {u.name} (#{u.accountNumber}) — {u.email}
                    </option>
                  ))}
              </select>
              <p className="text-[11px] text-indigo-700 dark:text-indigo-300">
                Minor accounts can share their Parent/Guardian&apos;s exact email and are opened
                exclusively by switching from the Parent&apos;s major account.
              </p>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {editingUser ? "Update Member" : "Create Member"}
            </button>
          </div>
        </form>
      </AppModal>

      <Member360Drawer
        userId={profile360Id}
        allMembers={users}
        isPrimaryAdmin={isPrimaryAdmin}
        onClose={() => setProfile360Id(null)}
        onSelectMember={(nextId) => setProfile360Id(nextId)}
        onEditMember={(m) => {
          setProfile360Id(null);
          openEdit(m);
        }}
        onAdjustAdvance={(m) => setAdjustMember(m)}
      />

      <ImportMembersModal
        open={importOpen}
        organizationId={
          isDev ? selectedOrgId || organizations[0]?._id || "" : actor?.organizationId || ""
        }
        onClose={() => setImportOpen(false)}
        onSuccess={invalidateFinance}
      />

      <AdvanceAdjustModal
        member={adjustMember}
        onClose={() => setAdjustMember(null)}
        onSuccess={invalidateFinance}
      />

      <ConfirmPasswordModal
        open={Boolean(deleteId)}
        onClose={() => setDeleteId(null)}
        onConfirmed={async () => {
          if (!deleteId) return;
          const res = await deleteUser(deleteId);
          if (!res.success) {
            toast.error(res.error || "Delete failed");
            return;
          }
          toast.success("Member deleted.");
          invalidateFinance();
        }}
        title="Delete Member Account"
        description="Members with existing deposits or loans cannot be deleted (disable them instead to preserve audit trails)."
        confirmLabel="Verify & Delete"
      />
    </div>
  );
}
