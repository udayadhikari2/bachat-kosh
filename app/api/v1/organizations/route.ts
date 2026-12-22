import { NextResponse } from "next/server";
import connectDB from "@/lib/db";
import Organization from "@/lib/models/Organization";
import User from "@/lib/models/User";
import BankLedger from "@/lib/models/BankLedger";
import { requireDeveloper, apiErrorResponse } from "@/lib/auth/guards";
import { compareNepaliMonths } from "@/lib/domain/nepali-date";

export async function GET() {
  try {
    await requireDeveloper(false);
    await connectDB();

    const [orgs, totalUsers, activeAdmins, allLedgers] = await Promise.all([
      Organization.find({})
        .select("-bankQr")
        .sort({ createdAt: -1 })
        .lean(),
      User.countDocuments({ role: "USER" }),
      User.countDocuments({ role: "ADMIN", isActive: true }),
      BankLedger.find({}).select("organizationId month closingBalance").lean(),
    ]);

    // Compute latest closing balance per org for real Global Liquidity
    const latestByOrg = new Map<string, { month: string; closingBalance: number }>();
    for (const l of allLedgers) {
      const key = l.organizationId.toString();
      const existing = latestByOrg.get(key);
      if (!existing || compareNepaliMonths(l.month, existing.month) > 0) {
        latestByOrg.set(key, { month: l.month, closingBalance: l.closingBalance || 0 });
      }
    }

    let globalLiquidity = 0;
    for (const entry of latestByOrg.values()) {
      globalLiquidity += entry.closingBalance;
    }

    return NextResponse.json({
      success: true,
      data: {
        organizations: orgs,
        stats: {
          totalOrganizations: orgs.length,
          activeOrganizations: orgs.filter((o) => o.isActive).length,
          totalUsers,
          activeAdmins,
          globalLiquidity,
        },
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
