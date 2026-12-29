import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import Deposit from "@/lib/models/Deposit";
import { requireMemberAccess, apiErrorResponse } from "@/lib/auth/guards";
import { escapeRegex, parseNepaliMonth } from "@/lib/domain/nepali-date";

/**
 * Returns live per-account deposit status (`UNPAID` | `PENDING` | `APPROVED`)
 * for a given Nepali month across the caller's own + approved linked family/minor accounts.
 * Powers the per-account Duplicate-Month Lock inside bundled family deposits!
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const monthParam = searchParams.get("month") || "";
    const userIdsParam = searchParams.get("userIds") || "";

    const parsed = parseNepaliMonth(monthParam);
    if (!parsed.valid) {
      return NextResponse.json({ success: false, error: "Valid Nepali month is required." }, { status: 400 });
    }

    const rawIds = userIdsParam
      .split(",")
      .map((s) => s.trim())
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .slice(0, 20);

    if (rawIds.length === 0) {
      return NextResponse.json({ success: true, data: {} });
    }

    // Verify access to EVERY requested account (self, linked with allowFamilySwitch, or guarded minor)
    const authorizedIds: string[] = [];
    for (const uid of rawIds) {
      try {
        await requireMemberAccess(uid, { allowFamilySwitch: true, verifyActive: false });
        authorizedIds.push(uid);
      } catch {
        // Skip unauthorized IDs safely
      }
    }

    await connectDB();
    const monthRegex = new RegExp(`^${escapeRegex(parsed.normalized)}$`, "i");

    const existing = await Deposit.find({
      userId: { $in: authorizedIds.map((id) => new mongoose.Types.ObjectId(id)) },
      depositType: "MONTHLY",
      month: { $regex: monthRegex },
      status: { $in: ["APPROVED", "PENDING"] },
    })
      .select("userId status amount fineApplied depositDate")
      .lean();

    const statusMap: Record<
      string,
      { status: "UNPAID" | "PENDING" | "APPROVED"; amount?: number; depositId?: string }
    > = {};

    for (const uid of authorizedIds) {
      statusMap[uid] = { status: "UNPAID" };
    }

    for (const dep of existing) {
      const uid = dep.userId.toString();
      const current = statusMap[uid];
      // APPROVED takes precedence over PENDING
      if (!current || current.status !== "APPROVED") {
        statusMap[uid] = {
          status: dep.status === "APPROVED" ? "APPROVED" : "PENDING",
          amount: dep.amount,
          depositId: dep._id.toString(),
        };
      }
    }

    return NextResponse.json({
      success: true,
      month: parsed.normalized,
      data: statusMap,
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
