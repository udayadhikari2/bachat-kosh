import { readFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";

export const dynamic = "force-dynamic";

async function fallbackIconResponse(): Promise<NextResponse> {
  const fallbackPath = path.join(process.cwd(), "public", "icons", "icon-512x512.png");
  const bytes = await readFile(fallbackPath);
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
    },
  });
}

/**
 * Dynamic PWA App Icon & Favicon endpoint:
 * Serves the uploaded Organization.logoUrl as an image response (works for both
 * Cloudinary HTTPS URLs and base64 data URIs), falling back cleanly to the default
 * Hamro Bachat icon if no custom logo has been uploaded yet.
 */
export async function GET() {
  try {
    await connectDB();
    const org = (await Organization.findOne({ isActive: { $ne: false } })
      .sort({ createdAt: 1 })
      .select("logoUrl")
      .lean()) as { logoUrl?: string } | null;

    const logoUrl = String(org?.logoUrl || "").trim();
    if (!logoUrl) {
      return fallbackIconResponse();
    }

    // Handle data:image/...;base64,... fallback storage cleanly
    const dataMatch = logoUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (dataMatch) {
      const mime = dataMatch[1];
      const buffer = Buffer.from(dataMatch[2], "base64");
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          "Content-Type": mime,
          "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
        },
      });
    }

    // Proxy remote HTTPS logo (e.g. Cloudinary) so same-origin PWA manifest & apple-touch-icon work reliably
    if (/^https?:\/\//i.test(logoUrl)) {
      const upstream = await fetch(logoUrl, { next: { revalidate: 300 } });
      if (upstream.ok) {
        const contentType = upstream.headers.get("content-type") || "image/png";
        const buf = Buffer.from(await upstream.arrayBuffer());
        return new NextResponse(buf, {
          status: 200,
          headers: {
            "Content-Type": contentType,
            "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
          },
        });
      }
    }

    return fallbackIconResponse();
  } catch {
    return fallbackIconResponse();
  }
}
