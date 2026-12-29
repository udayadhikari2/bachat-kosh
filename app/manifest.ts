import type { MetadataRoute } from "next";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";

export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  let orgName = "Hamro Bachat";
  let hasCustomLogo = false;
  let version = 0;

  try {
    await connectDB();
    const org = (await Organization.findOne({ isActive: { $ne: false } })
      .sort({ createdAt: 1 })
      .select("name logoUrl updatedAt")
      .lean()) as { name?: string; logoUrl?: string; updatedAt?: Date } | null;

    if (org?.name) orgName = org.name;
    if (org?.logoUrl) {
      hasCustomLogo = true;
      version = org.updatedAt ? new Date(org.updatedAt).getTime() : Date.now();
    }
  } catch {
    // Graceful static fallback during build or offline DB
  }

  const dynamicIcon = `/api/branding/icon?v=${version}`;

  return {
    name: `${orgName} — Cooperative Finance`,
    short_name: orgName.slice(0, 18),
    description:
      "Fast, transparent Nepali community savings and loan management portal for members and cooperative administrators.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#f8fafc",
    theme_color: "#059669",
    categories: ["finance", "productivity"],
    icons: hasCustomLogo
      ? [
          {
            src: `${dynamicIcon}&size=192`,
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: `${dynamicIcon}&size=512`,
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: `${dynamicIcon}&size=512&maskable=1`,
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ]
      : [
          {
            src: "/icons/icon-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icons/icon-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
    shortcuts: [
      {
        name: "My Deposits",
        short_name: "Deposits",
        url: "/dashboard?tab=deposit",
        icons: [
          {
            src: hasCustomLogo ? `${dynamicIcon}&size=192` : "/icons/icon-192x192.png",
            sizes: "192x192",
          },
        ],
      },
      {
        name: "My Loans",
        short_name: "Loans",
        url: "/dashboard?tab=loans",
        icons: [
          {
            src: hasCustomLogo ? `${dynamicIcon}&size=192` : "/icons/icon-192x192.png",
            sizes: "192x192",
          },
        ],
      },
    ],
  };
}
