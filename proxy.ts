import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

const DEVELOPER_ONLY_PREFIXES = ["/dashboard/organizations"];
const ADMIN_ONLY_PREFIXES = [
  "/dashboard/users",
  "/dashboard/deposits",
  "/dashboard/loans",
  "/dashboard/bank-ledger",
  "/dashboard/external-funds",
  "/dashboard/reports",
  "/dashboard/notifications",
];

export default withAuth(
  function proxy(req) {
    const token = req.nextauth.token as
      | { role?: string; isSecondaryAdmin?: boolean; isActive?: boolean }
      | null;
    const path = req.nextUrl.pathname;

    if (!token || token.isActive === false) {
      return NextResponse.redirect(new URL("/login", req.url));
    }

    const role = token.role;
    const isAdminOrSecondary = role === "ADMIN" || Boolean(token.isSecondaryAdmin);

    if (DEVELOPER_ONLY_PREFIXES.some((p) => path.startsWith(p))) {
      if (role !== "DEVELOPER") {
        return NextResponse.redirect(new URL("/dashboard", req.url));
      }
    }

    if (ADMIN_ONLY_PREFIXES.some((p) => path.startsWith(p))) {
      if (role !== "DEVELOPER" && !isAdminOrSecondary) {
        if (path.startsWith("/dashboard/deposits")) {
          return NextResponse.redirect(new URL("/dashboard?tab=deposit", req.url));
        }
        if (path.startsWith("/dashboard/loans")) {
          return NextResponse.redirect(new URL("/dashboard?tab=loans", req.url));
        }
        return NextResponse.redirect(new URL("/dashboard", req.url));
      }
    }

    if (path.startsWith("/dashboard/settings") && role === "USER" && !token.isSecondaryAdmin) {
      return NextResponse.redirect(new URL("/dashboard?tab=settings", req.url));
    }

    return NextResponse.next();
  },
  {
    callbacks: {
      authorized: ({ token }) => Boolean(token && (token as { isActive?: boolean }).isActive !== false),
    },
  }
);

export const config = {
  matcher: ["/dashboard/:path*", "/api/protected/:path*"],
};
