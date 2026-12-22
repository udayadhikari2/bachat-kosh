"use client";

import { useState } from "react";
import { Loader2, RotateCw, ZoomIn, ZoomOut, ExternalLink } from "lucide-react";
import { AppModal } from "./Modal";
import { useDepositProofQuery } from "@/hooks/queries/useDashboardQueries";

export function ProofViewerModal({
  depositId,
  directUrl,
  title = "Payment Proof",
  onClose,
}: {
  depositId: string | null;
  directUrl?: string | null;
  title?: string;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  const shouldFetch = Boolean(depositId && !directUrl);
  const { data: fetchedProof, isLoading, isError } = useDepositProofQuery(
    shouldFetch ? depositId : null
  );

  const open = Boolean(depositId || directUrl);
  const proofUrl = directUrl || fetchedProof || "";
  const isImage =
    proofUrl.startsWith("data:image/") ||
    proofUrl.startsWith("http://") ||
    proofUrl.startsWith("https://") ||
    proofUrl.startsWith("/uploads/");

  return (
    <AppModal
      open={open}
      onClose={() => {
        setZoom(1);
        setRotation(0);
        onClose();
      }}
      title={title}
      maxWidth="max-w-3xl"
      footer={
        isImage ? (
          <div className="flex items-center gap-2 w-full justify-between">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300 px-2">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, z + 0.25))}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer ml-1"
                aria-label="Rotate image"
              >
                <RotateCw className="w-4 h-4" />
              </button>
            </div>
            {proofUrl.startsWith("http") && (
              <a
                href={proofUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Open Original
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        ) : undefined
      }
    >
      {isLoading ? (
        <div className="h-72 flex flex-col items-center justify-center gap-2 text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
          <span className="text-sm">Loading receipt image...</span>
        </div>
      ) : isError || !proofUrl ? (
        <div className="h-56 flex items-center justify-center text-sm text-slate-500">
          No payment receipt image attached to this entry.
        </div>
      ) : isImage ? (
        <div className="min-h-[300px] max-h-[60vh] overflow-auto flex items-center justify-center bg-slate-100 dark:bg-slate-950 rounded-xl p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={proofUrl}
            alt={title}
            style={{
              transform: `scale(${zoom}) rotate(${rotation}deg)`,
              transition: "transform 150ms ease",
            }}
            className="max-h-[55vh] w-auto object-contain rounded-lg shadow-sm"
          />
        </div>
      ) : (
        <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-sm text-slate-700 dark:text-slate-200 break-all">
          {proofUrl}
        </div>
      )}
    </AppModal>
  );
}
