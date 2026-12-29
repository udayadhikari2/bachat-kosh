import { NextRequest, NextResponse } from "next/server";
import { GET as getOverview } from "@/app/api/v1/overview/route";
import { GET as getDeposits } from "@/app/api/v1/deposits/route";
import { GET as getAggregations } from "@/app/api/v1/aggregations/route";
import { GET as getLoans } from "@/app/api/v1/loans/route";
import { GET as getLedger } from "@/app/api/v1/ledger/route";
import { GET as getUsers } from "@/app/api/v1/users/route";
import { GET as getOrganizations } from "@/app/api/v1/organizations/route";
import { GET as getNotifications } from "@/app/api/v1/notifications/route";
import { GET as getMemberDashboard } from "@/app/api/v1/member/dashboard/route";
import { GET as getReports } from "@/app/api/v1/reports/route";
import { GET as getAnalytics } from "@/app/api/v1/analytics/route";
import { GET as getMember360 } from "@/app/api/v1/member-360/route";
import { GET as getLoan360 } from "@/app/api/v1/loan-360/route";
import { GET as getMemberReport } from "@/app/api/v1/member/reports/route";
import { GET as getFamilyRequests } from "@/app/api/v1/member/family-requests/route";
import { GET as getLinkedMonthStatus } from "@/app/api/v1/member/linked-month-status/route";
import { GET as getNavValuation } from "@/app/api/v1/nav-valuation/route";
import { GET as getAuditLogs } from "@/app/api/v1/audit-logs/route";
import { GET as getFiscalSummary } from "@/app/api/v1/fiscal-summary/route";
import { getDepositProof } from "@/lib/actions/deposit";
import { apiErrorResponse } from "@/lib/auth/guards";

/**
 * Single Unified Warm Data Endpoint:
 * Prevents lazy per-route compilation stalls in `next dev` AND eliminates
 * multi-lambda cold starts in Vercel production. Compiles once, stays warm!
 */
export async function GET(req: NextRequest) {
  try {
    const resource = new URL(req.url).searchParams.get("resource");

    switch (resource) {
      case "overview":
        return getOverview(req);
      case "deposits":
        return getDeposits(req);
      case "deposit-proof": {
        const id = new URL(req.url).searchParams.get("id");
        if (!id) {
          return NextResponse.json({ success: false, error: "Deposit id required" }, { status: 400 });
        }
        const res = await getDepositProof(id);
        return NextResponse.json(res, {
          status: res.success ? 200 : 404,
          headers: { "Cache-Control": "private, max-age=300" },
        });
      }
      case "aggregations":
        return getAggregations(req);
      case "loans":
        return getLoans(req);
      case "ledger":
        return getLedger(req);
      case "users":
        return getUsers(req);
      case "organizations":
        return getOrganizations();
      case "notifications":
        return getNotifications(req);
      case "member":
        return getMemberDashboard(req);
      case "reports":
        return getReports(req);
      case "analytics":
        return getAnalytics(req);
      case "member-360":
        return getMember360(req);
      case "loan-360":
        return getLoan360(req);
      case "member-report":
        return getMemberReport(req);
      case "family-requests":
        return getFamilyRequests();
      case "linked-month-status":
        return getLinkedMonthStatus(req);
      case "nav-valuation":
        return getNavValuation(req);
      case "audit-logs":
        return getAuditLogs(req);
      case "fiscal-summary":
        return getFiscalSummary(req);
      default:
        return NextResponse.json(
          { success: false, error: `Unknown resource: ${resource || "(none)"}` },
          { status: 400 }
        );
    }
  } catch (error) {
    return apiErrorResponse(error);
  }
}
