"use client";

import { useEffect, useState } from "react";
import { Landmark } from "lucide-react";

interface BrandingInfo {
  name: string;
  logoUrl: string;
  version: number;
}

let cachedBranding: BrandingInfo | null = null;
let inflightPromise: Promise<BrandingInfo> | null = null;

async function fetchBranding(force = false): Promise<BrandingInfo> {
  if (!force && cachedBranding) return cachedBranding;
  if (!force && inflightPromise) return inflightPromise;

  inflightPromise = fetch("/api/v1/branding", { cache: force ? "no-store" : "default" })
    .then((r) => r.json())
    .then((d) => {
      const info: BrandingInfo = {
        name: d?.name || "Hamro Bachat",
        logoUrl: d?.logoUrl || "",
        version: Number(d?.version || 0),
      };
      cachedBranding = info;
      return info;
    })
    .catch(() => ({
      name: "Hamro Bachat",
      logoUrl: "",
      version: 0,
    }))
    .finally(() => {
      inflightPromise = null;
    });

  return inflightPromise;
}

export function notifyBrandingUpdated(logoUrl?: string) {
  if (cachedBranding && typeof logoUrl === "string") {
    cachedBranding = { ...cachedBranding, logoUrl, version: Date.now() };
  } else {
    cachedBranding = null;
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("hb-branding-updated", { detail: { logoUrl } }));
  }
}

export function useSystemBranding() {
  const [branding, setBranding] = useState<BrandingInfo>(
    cachedBranding || { name: "Hamro Bachat", logoUrl: "", version: 0 }
  );

  useEffect(() => {
    let active = true;
    fetchBranding(false).then((info) => {
      if (active) setBranding(info);
    });

    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ logoUrl?: string }>).detail;
      if (typeof detail?.logoUrl === "string") {
        setBranding((prev) => ({ ...prev, logoUrl: detail.logoUrl || "", version: Date.now() }));
      } else {
        fetchBranding(true).then((info) => {
          if (active) setBranding(info);
        });
      }
    };

    window.addEventListener("hb-branding-updated", onUpdated);
    return () => {
      active = false;
      window.removeEventListener("hb-branding-updated", onUpdated);
    };
  }, []);

  return branding;
}

export function BrandLogo({
  size = "md",
  logoUrlOverride,
  className = "",
}: {
  size?: "sm" | "md" | "lg";
  logoUrlOverride?: string;
  className?: string;
}) {
  const branding = useSystemBranding();
  const src = logoUrlOverride !== undefined ? logoUrlOverride : branding.logoUrl;

  const boxCls =
    size === "lg"
      ? "w-14 h-14 rounded-2xl"
      : size === "sm"
        ? "w-8 h-8 rounded-lg"
        : "w-9 h-9 rounded-xl";
  const iconCls = size === "lg" ? "w-7 h-7" : size === "sm" ? "w-4 h-4" : "w-5 h-5";

  if (src) {
    return (
      <div
        className={`${boxCls} overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 shadow-xs flex items-center justify-center shrink-0 ${className}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={branding.name || "System Logo"}
          className="w-full h-full object-contain p-0.5"
        />
      </div>
    );
  }

  return (
    <div
      className={`${boxCls} bg-emerald-600 text-white flex items-center justify-center shadow-xs shrink-0 ${className}`}
    >
      <Landmark className={iconCls} />
    </div>
  );
}
