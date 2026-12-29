import { NextResponse } from "next/server";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";

export const dynamic = "force-dynamic";

/**
 * Lightweight public branding endpoint for Login, Forgot Password, Sidebar,
 * Member Header, and PWA shell. Returns ONLY non-sensitive brand name & logo URL.
 */
export async function GET() {
  try {
    await connectDB();
    const org = (await Organization.findOne({ isActive: { $ne: false } })
      .sort({ createdAt: 1 })
      .select("name logoUrl updatedAt")
      .lean()) as {
      name?: string;
      logoUrl?: string;
      updatedAt?: Date;
    } | null;

    return NextResponse.json(
      {
        success: true,
        name: org?.name || "Hamro Bachat",
        logoUrl: org?.logoUrl || "",
        version: org?.updatedAt ? new Date(org.updatedAt).getTime() : 0,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=30, stale-while-revalidate=120",
        },
      }
    );
  } catch {
    return NextResponse.json({
      success: true,
      name: "Hamro Bachat",
      logoUrl: "",
      version: 0,
    });
  }
}
