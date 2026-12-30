"use client";

import { useMemo, useState } from "react";
import { Search, Check, X } from "lucide-react";

export interface MemberOption {
  _id: string;
  name: string;
  nickname?: string;
  accountNumber?: string;
  profileImage?: string;
  advanceBalance?: number;
  role?: string;
  isActive?: boolean;
}

export function MemberSearchPicker({
  members,
  selectedId,
  onSelect,
  placeholder = "Search member by name or account #...",
  onlyActiveUsers = true,
}: {
  members: MemberOption[];
  selectedId: string;
  onSelect: (member: MemberOption | null) => void;
  placeholder?: string;
  onlyActiveUsers?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);

  const filtered = useMemo(() => {
    const base = onlyActiveUsers
      ? members.filter((m) => m.role === "USER" && m.isActive !== false)
      : members;
    const q = query.trim().toLowerCase();
    if (!q) return base.slice(0, 30);
    return base
      .filter(
        (m) =>
          m.name?.toLowerCase().includes(q) ||
          m.nickname?.toLowerCase().includes(q) ||
          m.accountNumber?.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [members, query, onlyActiveUsers]);

  const selected = useMemo(
    () => members.find((m) => m._id === selectedId) || null,
    [members, selectedId]
  );

  return (
    <div className="relative">
      {selected ? (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-emerald-300 dark:border-emerald-500/40 bg-emerald-50/50 dark:bg-emerald-500/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shrink-0 overflow-hidden">
              {selected.profileImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selected.profileImage}
                  alt={selected.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                selected.name.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {selected.name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                #{selected.accountNumber || "N/A"}
                {typeof selected.advanceBalance === "number"
                  ? ` • Credit: Rs. ${selected.advanceBalance.toLocaleString()}`
                  : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              onSelect(null);
              setQuery("");
            }}
            aria-label="Clear selected member"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/70 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 180)}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            placeholder={placeholder}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
          />
        </div>
      )}

      {open && !selected && (
        <div className="absolute z-40 left-0 right-0 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1">
          {filtered.length === 0 ? (
            <p className="px-4 py-3 text-xs text-slate-500">No matching members found.</p>
          ) : (
            filtered.map((m) => (
              <button
                key={m._id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect(m);
                  setOpen(false);
                  setQuery("");
                }}
                className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center shrink-0 overflow-hidden border border-emerald-200/70 dark:border-emerald-500/30">
                    {m.profileImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={m.profileImage}
                        alt={m.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      (m.name || "?").charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {m.name}
                      {m.nickname ? (
                        <span className="ml-1 text-xs font-normal text-slate-400">
                          ({m.nickname})
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      #{m.accountNumber || "N/A"}
                    </p>
                  </div>
                </div>
                {m._id === selectedId && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
