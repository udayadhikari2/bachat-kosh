import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import Organization from "@/lib/models/Organization";
import WebAuthnChallenge from "@/lib/models/WebAuthnChallenge";
import { sha256Hex } from "@/lib/email/crypto";
import { getOrgMailContext } from "@/lib/email/transporter";

const SESSION_REFRESH_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
export const SESSION_MAX_AGE_SECONDS = 24 * 60 * 60; // Strict 24-hour session timeout
const SESSION_MAX_AGE_MS = SESSION_MAX_AGE_SECONDS * 1000;

async function buildSessionUserPayload(user: {
  _id: { toString(): string };
  email: string;
  name: string;
  nickname?: string;
  role: string;
  organizationId?: { toString(): string };
  accountNumber?: string;
  isMinor?: boolean;
  isLoanApprover?: boolean;
  isSecondaryAdmin?: boolean;
  profileImage?: string;
}) {
  let organizationName: string | undefined;
  if (user.organizationId) {
    const org = (await Organization.findById(user.organizationId)
      .select("name isActive")
      .lean()) as { name?: string; isActive?: boolean } | null;
    if (org && org.isActive === false && user.role !== "DEVELOPER") {
      return null;
    }
    organizationName = org?.name;
  }

  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    nickname: user.nickname || undefined,
    role: user.role,
    organizationId: user.organizationId?.toString(),
    organizationName,
    accountNumber: user.accountNumber,
    isMinor: !!user.isMinor,
    isLoanApprover: !!user.isLoanApprover,
    isSecondaryAdmin: !!user.isSecondaryAdmin,
    profileImage: user.profileImage || undefined,
  };
}

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
    maxAge: SESSION_MAX_AGE_SECONDS, // 24 hours
  },
  jwt: {
    maxAge: SESSION_MAX_AGE_SECONDS, // 24 hours
  },
  providers: [
    CredentialsProvider({
      id: "credentials",
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        try {
          if (!credentials?.email || !credentials?.password) {
            return null;
          }

          await connectDB();
          const email = credentials.email.toLowerCase().trim();
          // Primary username lookup strictly targets Major/Adult accounts (minors switch via Parent!)
          const user = await User.findOne({ email, isMinor: { $ne: true } }).select("+password");

          if (!user) {
            const minorOnly = await User.exists({ email, isMinor: true });
            if (minorOnly) {
              throw new Error("MINOR_DIRECT_LOGIN_BLOCKED");
            }
            return null;
          }

          if (!user.isActive || !user.password) {
            return null;
          }

          const isPasswordCorrect = await bcrypt.compare(credentials.password, user.password);
          if (!isPasswordCorrect) {
            return null;
          }

          // First-Login Email Verification Gate for members when org Google SMTP is active
          if (user.role === "USER" && !user.emailVerified && user.organizationId) {
            const mailCtx = await getOrgMailContext(user.organizationId.toString());
            if (mailCtx) {
              throw new Error("EMAIL_ACTIVATION_REQUIRED");
            }
          }

          return buildSessionUserPayload(user);
        } catch (error) {
          if (
            error instanceof Error &&
            (error.message === "MINOR_DIRECT_LOGIN_BLOCKED" ||
              error.message === "EMAIL_ACTIVATION_REQUIRED")
          ) {
            throw error;
          }
          console.error("[AUTH] Authorization error:", error instanceof Error ? error.message : error);
          return null;
        }
      },
    }),
    CredentialsProvider({
      id: "passkey",
      name: "Passkey",
      credentials: {
        token: { label: "Passkey Token", type: "text" },
      },
      async authorize(credentials) {
        try {
          const rawToken = String(credentials?.token || "").trim();
          if (!rawToken) return null;

          await connectDB();
          const tokenHash = sha256Hex(rawToken);
          const challenge = await WebAuthnChallenge.findOneAndDelete({
            key: `login:${tokenHash}`,
            type: "LOGIN_TOKEN",
            expiresAt: { $gt: new Date() },
          });
          if (!challenge || !challenge.userId) return null;

          const user = await User.findById(challenge.userId).lean();
          if (!user || !user.isActive || user.isMinor) return null;

          return buildSessionUserPayload(user);
        } catch (error) {
          console.error("[AUTH_PASSKEY] Error:", error instanceof Error ? error.message : error);
          return null;
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        const u = user as unknown as Record<string, unknown>;
        token.id = user.id;
        token.email = user.email;
        token.name = user.name;
        token.nickname = u.nickname as string | undefined;
        token.role = u.role as string;
        token.organizationId = u.organizationId as string | undefined;
        token.organizationName = u.organizationName as string | undefined;
        token.accountNumber = u.accountNumber as string | undefined;
        token.isMinor = Boolean(u.isMinor);
        token.isLoanApprover = Boolean(u.isLoanApprover);
        token.isSecondaryAdmin = Boolean(u.isSecondaryAdmin);
        token.profileImage = u.profileImage as string | undefined;
        token.isActive = true;
        token.issuedAt = Date.now();
        token.lastChecked = Date.now();
        return token;
      }

      // Enforce hard 24-hour absolute session expiry
      const issuedAt = (token.issuedAt as number) || 0;
      if (issuedAt > 0 && Date.now() - issuedAt >= SESSION_MAX_AGE_MS) {
        token.isActive = false;
        token.expired = true;
        return token;
      }

      const lastChecked = (token.lastChecked as number) || 0;
      const shouldRefresh =
        trigger === "update" || Date.now() - lastChecked > SESSION_REFRESH_INTERVAL_MS;

      if (shouldRefresh && token.id) {
        try {
          await connectDB();
          const fresh = (await User.findById(token.id)
            .select(
              "name nickname email role organizationId accountNumber isMinor isLoanApprover isSecondaryAdmin isActive profileImage"
            )
            .lean()) as {
            name: string;
            nickname?: string;
            email: string;
            role: string;
            organizationId?: { toString(): string };
            accountNumber?: string;
            isMinor?: boolean;
            isLoanApprover?: boolean;
            isSecondaryAdmin?: boolean;
            isActive: boolean;
            profileImage?: string;
          } | null;

          if (!fresh || !fresh.isActive || fresh.isMinor) {
            token.isActive = false;
            return token;
          }

          token.name = fresh.name;
          token.nickname = fresh.nickname;
          token.email = fresh.email;
          token.role = fresh.role;
          token.organizationId = fresh.organizationId?.toString();
          token.accountNumber = fresh.accountNumber;
          token.isMinor = Boolean(fresh.isMinor);
          token.isLoanApprover = Boolean(fresh.isLoanApprover);
          token.isSecondaryAdmin = Boolean(fresh.isSecondaryAdmin);
          token.profileImage = fresh.profileImage;
          token.isActive = true;
          token.lastChecked = Date.now();
        } catch {
          // Keep existing token on transient DB error
        }
      }

      return token;
    },
    async session({ session, token }) {
      if (token.isActive === false || token.expired === true) {
        return { ...session, user: undefined, expired: true } as unknown as typeof session;
      }
      if (session.user) {
        const sUser = session.user as Record<string, unknown>;
        sUser.id = token.id;
        sUser.email = token.email;
        sUser.name = token.name;
        sUser.nickname = token.nickname;
        sUser.role = token.role;
        sUser.organizationId = token.organizationId;
        sUser.organizationName = token.organizationName;
        sUser.accountNumber = token.accountNumber;
        sUser.isMinor = Boolean(token.isMinor);
        sUser.isLoanApprover = Boolean(token.isLoanApprover);
        sUser.isSecondaryAdmin = Boolean(token.isSecondaryAdmin);
        sUser.profileImage = token.profileImage;
        sUser.sessionExpiresAt = ((token.issuedAt as number) || Date.now()) + SESSION_MAX_AGE_MS;
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
  secret: process.env.NEXTAUTH_SECRET,
};
