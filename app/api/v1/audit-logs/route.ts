import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import connectDB from "@/lib/db";
import AdminAudit from "@/lib/models/AdminAudit";
import User from "@/lib/models/User";
import { requireOrgAdmin, apiErrorResponse } from "@/lib/auth/guards";
import { escapeRegex } from "@/lib/domain/nepali-date";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const requestedOrgId = searchParams.get("orgId");
    const actionFilter = searchParams.get("action") || "ALL";
    const search = (searchParams.get("search") || "").trim();
    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const limit = Math.min(100, Math.max(5, Number(searchParams.get("limit")) || 30));

    const { organizationId } = await requireOrgAdmin(requestedOrgId, {
      allowSecondary: false,
      allowDeveloper: true,
      verifyActive: false,
    });

    await connectDB();

    const query: Record<string, unknown> = { organizationId };
    if (actionFilter && actionFilter !== "ALL") {
      query.action = actionFilter;
    }
    if (search) {
      query.action = { $regex: escapeRegex(search), $options: "i" };
    }

    const skip = (page - 1) * limit;
    const [logs, total, distinctActions] = await Promise.all([
      AdminAudit.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AdminAudit.countDocuments(query),
      AdminAudit.distinct("action", { organizationId }),
    ]);

    // Resolve admin names in one batched query
    const adminObjectIds = Array.from(
      new Set(logs.map((l) => l.adminId).filter((id) => mongoose.Types.ObjectId.isValid(id)))
    ).map((id) => new mongoose.Types.ObjectId(id));

    const admins =
      adminObjectIds.length > 0
        ? await User.find({ _id: { $in: adminObjectIds } })
            .select("_id name email role")
            .lean()
        : [];
    const adminMap = new Map(admins.map((a) => [a._id.toString(), a]));

    const enriched = logs.map((l) => {
      const actor = adminMap.get(String(l.adminId));
      return {
        _id: l._id.toString(),
        action: l.action,
        status: l.status,
        adminId: l.adminId,
        adminName: actor?.name || "System / Admin",
        adminEmail: actor?.email || "",
        previousValues: l.previousValues ?? null,
        newValues: l.newValues ?? null,
        createdAt: l.createdAt,
      };
    });

    return NextResponse.json({
      success: true,
      data: JSON.parse(JSON.stringify(enriched)),
      actions: (distinctActions || []).sort(),
      pagination: {
        total,
        pages: Math.max(1, Math.ceil(total / limit)),
        currentPage: page,
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
