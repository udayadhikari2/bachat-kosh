"use client";

import { useState } from "react";
import toast from "react-hot-toast";
import { Download, FileSpreadsheet, Upload, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import { AppModal } from "@/components/ui/Modal";
import { bulkImportUsers } from "@/lib/actions/user";

interface ParsedMemberRow {
  name: string;
  accountNumber: string;
  email: string;
  phoneNumber?: string;
  gender?: string;
  committeeRole?: string;
  nickname?: string;
  dateOfBirth?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  _valid: boolean;
  _error?: string;
}

export default function ImportMembersModal({
  open,
  organizationId,
  onClose,
  onSuccess,
}: {
  open: boolean;
  organizationId: string;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [rows, setRows] = useState<ParsedMemberRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [importing, setImporting] = useState(false);

  const validRows = rows.filter((r) => r._valid);
  const invalidCount = rows.length - validRows.length;

  const handleDownloadTemplate = async () => {
    const XLSX = await import("xlsx");
    const sample = [
      {
        name: "Ram Bahadur Thapa",
        accountNumber: "HB-101",
        email: "ram.thapa@example.com",
        phoneNumber: "9841000000",
        gender: "Male",
        committeeRole: "Sadasya",
        nickname: "Ram",
        dateOfBirth: "1992-05-14",
        street: "Putalisadak",
        city: "Kathmandu",
        state: "Bagmati",
        zip: "44600",
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sample);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "MembersTemplate");
    XLSX.writeFile(wb, "hamro-bachat-member-import-template.xlsx");
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);

    try {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const raw: Record<string, unknown>[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

      const parsed: ParsedMemberRow[] = raw.map((r) => {
        const name = String(r.name || r.Name || r["Full Name"] || "").trim();
        const accountNumber = String(
          r.accountNumber || r["Account Number"] || r["Account #"] || r.account || ""
        ).trim();
        const email = String(r.email || r.Email || "").toLowerCase().trim();
        const phoneNumber = String(r.phoneNumber || r.Phone || r.phone || "").trim() || undefined;
        const gender = String(r.gender || r.Gender || "").trim() || undefined;
        const committeeRole =
          String(r.committeeRole || r.Committee || r["Committee Role"] || "").trim() || "Sadasya";
        const nickname = String(r.nickname || r.Nickname || "").trim() || undefined;
        const dateOfBirth = String(r.dateOfBirth || r.DOB || "").trim() || undefined;
        const street = String(r.street || r.Street || "").trim() || undefined;
        const city = String(r.city || r.City || "").trim() || undefined;
        const state = String(r.state || r.State || "").trim() || undefined;
        const zip = String(r.zip || r.Zip || "").trim() || undefined;

        const missing: string[] = [];
        if (!name) missing.push("name");
        if (!accountNumber) missing.push("accountNumber");
        if (!email || !email.includes("@")) missing.push("valid email");

        return {
          name,
          accountNumber,
          email,
          phoneNumber,
          gender,
          committeeRole,
          nickname,
          dateOfBirth,
          street,
          city,
          state,
          zip,
          _valid: missing.length === 0,
          _error: missing.length > 0 ? `Missing ${missing.join(", ")}` : undefined,
        };
      });

      setRows(parsed);
      if (parsed.length === 0) {
        toast.error("Spreadsheet is empty.");
      }
    } catch {
      toast.error("Could not parse file. Upload a valid .xlsx, .xls, or .csv file.");
    }
  };

  const handleImport = async () => {
    if (validRows.length === 0) return;
    if (!organizationId) {
      toast.error("Select an organization before importing.");
      return;
    }
    setImporting(true);
    try {
      const payload = validRows.map(({ _valid, _error, ...rest }) => rest);
      const res = await bulkImportUsers(payload, organizationId);
      if (!res.success) {
        toast.error(res.error || "Import failed");
        return;
      }
      const warning = "warning" in res && res.warning ? ` (${res.warning})` : "";
      const count = "count" in res ? res.count : validRows.length;
      toast.success(`Imported ${count} member(s) successfully!${warning}`);
      setRows([]);
      setFileName("");
      onSuccess();
      onClose();
    } finally {
      setImporting(false);
    }
  };

  return (
    <AppModal
      open={open}
      onClose={onClose}
      title="Bulk Import Members (Excel / CSV)"
      subtitle="Imported members receive default password User@123 and standard USER role."
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <FileSpreadsheet className="w-8 h-8 text-emerald-600 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Step 1: Prepare your Excel sheet
              </p>
              <p className="text-xs text-slate-500">
                Required columns: <code>name</code>, <code>accountNumber</code>, <code>email</code>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="h-9 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download Template
          </button>
        </div>

        <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 transition-colors cursor-pointer bg-white dark:bg-slate-900">
          <Upload className="w-6 h-6 text-emerald-600" />
          <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            {fileName || "Click to upload .xlsx, .xls, or .csv file"}
          </span>
          <span className="text-xs text-slate-500">
            Duplicates are safely skipped without affecting existing members
          </span>
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        {rows.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" /> {validRows.length} valid row(s) ready
              </span>
              {invalidCount > 0 && (
                <span className="font-semibold text-rose-600 inline-flex items-center gap-1">
                  <AlertCircle className="w-4 h-4" /> {invalidCount} invalid row(s) will be skipped
                </span>
              )}
            </div>

            <div className="max-h-56 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="px-3 py-2">Name</th>
                    <th className="px-3 py-2">Account #</th>
                    <th className="px-3 py-2">Email</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {rows.slice(0, 50).map((r, i) => (
                    <tr
                      key={`${r.email}-${i}`}
                      className={r._valid ? "" : "bg-rose-50/70 dark:bg-rose-500/10"}
                    >
                      <td className="px-3 py-2 font-medium">{r.name || "—"}</td>
                      <td className="px-3 py-2">{r.accountNumber || "—"}</td>
                      <td className="px-3 py-2">{r.email || "—"}</td>
                      <td className="px-3 py-2">
                        {r._valid ? (
                          <span className="text-emerald-600 font-semibold">Ready</span>
                        ) : (
                          <span className="text-rose-600 font-semibold">{r._error}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={validRows.length === 0 || importing}
            onClick={handleImport}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
          >
            {importing && <Loader2 className="w-4 h-4 animate-spin" />}
            Import {validRows.length} Member{validRows.length === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </AppModal>
  );
}
