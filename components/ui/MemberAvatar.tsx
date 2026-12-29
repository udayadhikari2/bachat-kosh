"use client";

import { useState } from "react";
import { X, ZoomIn } from "lucide-react";

const SIZE_CLASSES = {
  sm: "w-8 h-8 text-xs",
  md: "w-9 h-9 text-xs",
  lg: "w-11 h-11 text-sm",
} as const;

/**
 * Clickable Member Avatar with built-in full-size photo lightbox modal.
 * Helps admins instantly distinguish members who share the same name.
 */
export function MemberAvatar({
  src,
  name,
  accountNumber,
  size = "md",
  className = "",
}: {
  src?: string | null;
  name?: string | null;
  accountNumber?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const displayName = name || "Member";
  const initial = displayName.trim().charAt(0).toUpperCase() || "M";
  const hasImage = Boolean(src);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (hasImage) setLightboxOpen(true);
        }}
        title={hasImage ? `Click to view ${displayName}'s photo` : displayName}
        aria-label={hasImage ? `View ${displayName}'s profile photo` : displayName}
        className={`relative group rounded-full overflow-hidden shrink-0 flex items-center justify-center font-bold border border-emerald-200 dark:border-emerald-500/30 bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 ${
          SIZE_CLASSES[size]
        } ${hasImage ? "cursor-pointer hover:ring-2 hover:ring-emerald-500/60 transition-all" : "cursor-default"} ${className}`}
      >
        {hasImage ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src!}
              alt={displayName}
              className="w-full h-full object-cover"
            />
            <span className="absolute inset-0 bg-slate-950/0 group-hover:bg-slate-950/35 flex items-center justify-center transition-colors">
              <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
            </span>
          </>
        ) : (
          initial
        )}
      </button>

      {lightboxOpen && hasImage && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxOpen(false);
          }}
        >
          <div
            className="relative max-w-md w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  {displayName}
                </p>
                {accountNumber && (
                  <p className="text-xs text-slate-500">Account #{accountNumber}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                aria-label="Close image preview"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src!}
                alt={displayName}
                className="max-h-[70vh] w-auto max-w-full rounded-xl object-contain shadow-sm"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
