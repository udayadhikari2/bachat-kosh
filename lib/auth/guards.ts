import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth-config";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";

export type UserRole = "DEVELOPER" | "ADMIN" | "USER";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  nickname?: string;
  role: UserRole;
  organizationId?: string;
  organizationName?: string;
  accountNumber?: string;
  isMinor: boolean;
  isLoanApprover: boolean;
  isSecondaryAdmin: boolean;
  profileImage?: string;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

export async function requireSession(options?: { verifyActive?: boolean }): Promise<SessionUser> {
  const session = await getServerSession(authOptions);
  const rawUser = session?.user as Partial<SessionUser> | undefined;

  if (!rawUser || !rawUser.id || !rawUser.role) {
    throw new AuthError("Unauthorized: Please sign in.", 401);
  }

  if (options?.verifyActive) {
    await connectDB();
    const dbUser = (await User.findById(rawUser.id)
      .select("role organizationId isActive isLoanApprover isSecondaryAdmin isMinor accountNumber name nickname email profileImage")
      .lean()) as {
      role: UserRole;
      organizationId?: { toString(): string };
      isActive: boolean;
      isLoanApprover?: boolean;
      isSecondaryAdmin?: boolean;
      isMinor?: boolean;
      accountNumber?: string;
      name: string;
      nickname?: string;
      email: string;
      profileImage?: string;
    } | null;

    if (!dbUser || !dbUser.isActive) {
      throw new AuthError("Account is inactive or not found.", 401);
    }

    return {
      id: rawUser.id,
      email: dbUser.email,
      name: dbUser.name,
      nickname: dbUser.nickname,
      role: dbUser.role,
      organizationId: dbUser.organizationId?.toString(),
      organizationName: rawUser.organizationName,
      accountNumber: dbUser.accountNumber,
      isMinor: Boolean(dbUser.isMinor),
      isLoanApprover: Boolean(dbUser.isLoanApprover),
      isSecondaryAdmin: Boolean(dbUser.isSecondaryAdmin),
      profileImage: dbUser.profileImage,
    };
  }

  return {
    id: rawUser.id,
    email: rawUser.email || "",
    name: rawUser.name || "",
    nickname: rawUser.nickname,
    role: rawUser.role,
    organizationId: rawUser.organizationId,
    organizationName: rawUser.organizationName,
    accountNumber: rawUser.accountNumber,
    isMinor: Boolean(rawUser.isMinor),
    isLoanApprover: Boolean(rawUser.isLoanApprover),
    isSecondaryAdmin: Boolean(rawUser.isSecondaryAdmin),
    profileImage: rawUser.profileImage,
  };
}

export async function requireDeveloper(verifyActive = true): Promise<SessionUser> {
  const user = await requireSession({ verifyActive });
  if (user.role !== "DEVELOPER") {
    throw new AuthError("Forbidden: Developer access required.", 403);
  }
  return user;
}

/**
 * Verifies the caller has administrative authority over targetOrgId.
 * - Primary ADMIN: full authority within their own organizationId.
 * - Secondary Admin (isSecondaryAdmin): permitted when allowSecondary !== false (operational actions).
 *   Destructive/baseline actions pass { allowSecondary: false }.
 * - DEVELOPER: permitted when allowDeveloper === true (must supply targetOrgId).
 */
export async function requireOrgAdmin(
  targetOrgId?: string | null,
  options?: { allowSecondary?: boolean; allowDeveloper?: boolean; verifyActive?: boolean }
): Promise<{ user: SessionUser; organizationId: string }> {
  const allowSecondary = options?.allowSecondary ?? true;
  const allowDeveloper = options?.allowDeveloper ?? false;
  const user = await requireSession({ verifyActive: options?.verifyActive ?? true });

  if (user.role === "DEVELOPER") {
    if (!allowDeveloper) {
      throw new AuthError("Forbidden: Organization administrator access required.", 403);
    }
    if (!targetOrgId) {
      throw new AuthError("Organization ID is required.", 400);
    }
    return { user, organizationId: targetOrgId };
  }

  const isPrimaryAdmin = user.role === "ADMIN";
  const isAllowedSecondary = allowSecondary && user.isSecondaryAdmin;

  if (!isPrimaryAdmin && !isAllowedSecondary) {
    throw new AuthError(
      allowSecondary
        ? "Forbidden: Administrative access required."
        : "Forbidden: Primary Administrator access required for this action.",
      403
    );
  }

  if (!user.organizationId) {
    throw new AuthError("Forbidden: No organization assigned to your account.", 403);
  }

  if (targetOrgId && targetOrgId.toString() !== user.organizationId.toString()) {
    throw new AuthError("Forbidden: Cross-organization access denied.", 403);
  }

  return { user, organizationId: user.organizationId };
}

export async function requireLoanApprover(targetOrgId: string): Promise<SessionUser> {
  const user = await requireSession({ verifyActive: true });
  if (user.role !== "ADMIN" && !user.isLoanApprover && !user.isSecondaryAdmin) {
    throw new AuthError("Forbidden: Loan approver authority required.", 403);
  }
  if (user.organizationId !== targetOrgId.toString()) {
    throw new AuthError("Forbidden: Cross-organization access denied.", 403);
  }
  return user;
}

/**
 * Verifies the caller can read or act on behalf of targetUserId:
 * - Same user
 * - Guardian of a minor
 * - Linked family member when targetUser.allowFamilySwitch === true
 * - Primary/Secondary Admin of the same organization (or Developer)
 */
export async function requireMemberAccess(
  targetUserId: string,
  options?: { allowFamilySwitch?: boolean; verifyActive?: boolean }
): Promise<{ actor: SessionUser; isAdminActor: boolean }> {
  const actor = await requireSession({ verifyActive: options?.verifyActive ?? false });

  if (actor.id === targetUserId) {
    return { actor, isAdminActor: actor.role === "ADMIN" || actor.isSecondaryAdmin || actor.role === "DEVELOPER" };
  }

  await connectDB();
  const target = (await User.findById(targetUserId)
    .select("organizationId guardianId allowFamilySwitch familyMembers")
    .lean()) as {
    organizationId?: { toString(): string };
    guardianId?: { toString(): string };
    allowFamilySwitch?: boolean;
    familyMembers?: { memberId: { toString(): string } }[];
  } | null;

  if (!target) {
    throw new AuthError("Member not found.", 404);
  }

  if (actor.role === "DEVELOPER") {
    return { actor, isAdminActor: true };
  }

  if (
    (actor.role === "ADMIN" || actor.isSecondaryAdmin) &&
    actor.organizationId &&
    target.organizationId?.toString() === actor.organizationId
  ) {
    return { actor, isAdminActor: true };
  }

  if (target.guardianId?.toString() === actor.id) {
    return { actor, isAdminActor: false };
  }

  if (options?.allowFamilySwitch !== false && target.allowFamilySwitch) {
    // Check either direction of family link
    const actorDoc = (await User.findById(actor.id).select("familyMembers").lean()) as {
      familyMembers?: { memberId: { toString(): string } }[];
    } | null;
    const linkedFromActor = actorDoc?.familyMembers?.some(
      (f) => f.memberId?.toString() === targetUserId
    );
    const linkedFromTarget = target.familyMembers?.some(
      (f) => f.memberId?.toString() === actor.id
    );
    if (linkedFromActor || linkedFromTarget) {
      return { actor, isAdminActor: false };
    }
  }

  throw new AuthError("Forbidden: You do not have access to this member account.", 403);
}

export function isAdminRole(user?: Partial<SessionUser> | null): boolean {
  if (!user) return false;
  return user.role === "ADMIN" || Boolean(user.isSecondaryAdmin);
}

export function apiErrorResponse(error: unknown) {
  if (error instanceof AuthError) {
    return NextResponse.json({ success: false, error: error.message }, { status: error.status });
  }
  const message = error instanceof Error ? error.message : "Internal server error";
  return NextResponse.json({ success: false, error: message }, { status: 500 });
}

export function actionErrorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Operation failed";
  return { success: false as const, error: message };
}
