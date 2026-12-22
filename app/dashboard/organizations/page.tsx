"use client";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Building2, Plus, Search, KeyRound, Power, Edit3, Loader2 } from "lucide-react";
import PageHeader from "@/components/dashboard/PageHeader";
import { StatusBadge, TableSkeleton, EmptyState, formatRs } from "@/components/ui/Primitives";
import { AppModal } from "@/components/ui/Modal";
import { useOrganizationsQuery } from "@/hooks/queries/useDashboardQueries";
import {
  assignOrgAdmin,
  createOrganization,
  toggleOrganizationStatus,
  updateOrganization,
} from "@/lib/actions/organization";

export default function OrganizationsPage() {
  const { data, isLoading, refetch } = useOrganizationsQuery();
  const orgs = data?.organizations || [];

  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingOrg, setEditingOrg] = useState<any | null>(null);
  const [adminOrg, setAdminOrg] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);

  const [orgForm, setOrgForm] = useState({
    name: "",
    bankName: "",
    accountName: "",
    accountNo: "",
    depositAmount: 1000,
    lateFee: 30,
    interestRate: 12,
    penaltyRate: 20,
    renewalPeriod: 180,
    serviceChargeRate: 0.5,
  });

  const [adminForm, setAdminForm] = useState({ name: "", email: "", password: "" });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orgs;
    return orgs.filter(
      (o: any) =>
        o.name?.toLowerCase().includes(q) || o.bankDetails?.bankName?.toLowerCase().includes(q)
    );
  }, [orgs, search]);

  const openCreate = () => {
    setEditingOrg(null);
    setOrgForm({
      name: "",
      bankName: "",
      accountName: "",
      accountNo: "",
      depositAmount: 1000,
      lateFee: 30,
      interestRate: 12,
      penaltyRate: 20,
      renewalPeriod: 180,
      serviceChargeRate: 0.5,
    });
    setFormOpen(true);
  };

  const openEdit = (o: any) => {
    setEditingOrg(o);
    setOrgForm({
      name: o.name || "",
      bankName: o.bankDetails?.bankName || "",
      accountName: o.bankDetails?.accountName || "",
      accountNo: o.bankDetails?.accountNo || "",
      depositAmount: o.config?.monthlyDepositAmount ?? 1000,
      lateFee: o.config?.lateFee ?? 30,
      interestRate: o.config?.interestRate ?? 12,
      penaltyRate: o.config?.penaltyRate ?? 20,
      renewalPeriod: o.config?.renewalPeriod ?? 180,
      serviceChargeRate: o.config?.serviceChargeRate ?? 0.5,
    });
    setFormOpen(true);
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const fd = new FormData();
      Object.entries(orgForm).forEach(([k, v]) => fd.append(k, String(v)));
      const res = editingOrg
        ? await updateOrganization(editingOrg._id, fd)
        : await createOrganization(fd);
      if (!res.success) {
        toast.error(res.error || "Save failed");
        return;
      }
      toast.success(editingOrg ? "Organization updated." : "Organization created.");
      setFormOpen(false);
      refetch();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminOrg) return;
    setSaving(true);
    try {
      const res = await assignOrgAdmin(
        adminOrg._id,
        adminForm.name,
        adminForm.email,
        adminForm.password
      );
      if (!res.success) {
        toast.error(res.error || "Could not assign admin");
        return;
      }
      toast.success("Organization admin credentials updated.");
      setAdminOrg(null);
      setAdminForm({ name: "", email: "", password: "" });
      refetch();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organizations"
        description="Provision and configure cooperative tenants and primary administrator credentials."
        actions={
          <button
            type="button"
            onClick={openCreate}
            className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Organization
          </button>
        }
      />

      <div className="relative w-full sm:w-80">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search organization or bank..."
          className="w-full h-9 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        />
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        {isLoading ? (
          <TableSkeleton rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState title="No matching organizations" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-semibold uppercase text-slate-500">
                  <th className="px-5 py-3">Organization</th>
                  <th className="px-5 py-3">Bank Details</th>
                  <th className="px-5 py-3">Policy</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {filtered.map((o: any) => (
                  <tr key={o._id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3.5 font-semibold text-slate-900 dark:text-white flex items-center gap-2.5">
                      <Building2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      {o.name}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600 dark:text-slate-300">
                      <p className="font-medium">{o.bankDetails?.bankName || "—"}</p>
                      <p className="text-slate-500">{o.bankDetails?.accountNo || "—"}</p>
                    </td>
                    <td className="px-5 py-3.5 text-xs tabular-nums">
                      <p>{formatRs(o.config?.monthlyDepositAmount ?? 0)} / mo</p>
                      <p className="text-slate-500">
                        {o.config?.interestRate ?? 12}% int • {o.config?.penaltyRate ?? 20}% pen
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={o.isActive ? "ACTIVE" : "DELETED"} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setAdminOrg(o);
                            setAdminForm({ name: "", email: "", password: "" });
                          }}
                          title="Assign / Reset Admin Credentials"
                          className="p-1.5 rounded-lg text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-500/15 cursor-pointer"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(o)}
                          title="Edit Organization"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 cursor-pointer"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await toggleOrganizationStatus(o._id, o.isActive);
                            if (res.success) {
                              toast.success("Status updated.");
                              refetch();
                            }
                          }}
                          title="Toggle Active Status"
                          className="p-1.5 rounded-lg text-slate-500 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-500/15 cursor-pointer"
                        >
                          <Power className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Org Modal */}
      <AppModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingOrg ? `Edit ${editingOrg.name}` : "Create Organization"}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSaveOrg} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium mb-1">Organization Name</label>
              <input
                type="text"
                required
                value={orgForm.name}
                onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Bank Name</label>
              <input
                type="text"
                required
                value={orgForm.bankName}
                onChange={(e) => setOrgForm({ ...orgForm, bankName: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Account Holder Name</label>
              <input
                type="text"
                required
                value={orgForm.accountName}
                onChange={(e) => setOrgForm({ ...orgForm, accountName: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Account Number</label>
              <input
                type="text"
                required
                value={orgForm.accountNo}
                onChange={(e) => setOrgForm({ ...orgForm, accountNo: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Monthly Deposit (Rs.)</label>
              <input
                type="number"
                min="0"
                value={orgForm.depositAmount}
                onChange={(e) => setOrgForm({ ...orgForm, depositAmount: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Flat Late Fee (Rs.)</label>
              <input
                type="number"
                min="0"
                value={orgForm.lateFee}
                onChange={(e) => setOrgForm({ ...orgForm, lateFee: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Annual Interest Rate (%)</label>
              <input
                type="number"
                min="0"
                step="0.1"
                value={orgForm.interestRate}
                onChange={(e) => setOrgForm({ ...orgForm, interestRate: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Overdue Penalty Rate (%)</label>
              <input
                type="number"
                min="0"
                step="0.1"
                value={orgForm.penaltyRate}
                onChange={(e) => setOrgForm({ ...orgForm, penaltyRate: Number(e.target.value) })}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm tabular-nums"
              />
            </div>
          </div>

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
              Save Organization
            </button>
          </div>
        </form>
      </AppModal>

      {/* Assign Admin Credentials Modal */}
      <AppModal
        open={Boolean(adminOrg)}
        onClose={() => setAdminOrg(null)}
        title={`Admin Credentials — ${adminOrg?.name || ""}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveAdmin} className="space-y-4">
          <div>
            <label className="block text-sm font-medium mb-1">Admin Name</label>
            <input
              type="text"
              required
              value={adminForm.name}
              onChange={(e) => setAdminForm({ ...adminForm, name: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Admin Email</label>
            <input
              type="email"
              required
              value={adminForm.email}
              onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div>
            <label className="block text-sm font-medium mb-1">Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={adminForm.password}
              onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAdminOrg(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Credentials
            </button>
          </div>
        </form>
      </AppModal>
    </div>
  );
}
