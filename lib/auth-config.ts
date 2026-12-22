import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import Organization from "@/lib/models/Organization";

const SESSION_REFRESH_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

export const authOptions: NextAuthOptions = {
  session: {
    strategy: "jwt",
    maxAge: 7 * 24 * 60 * 60, // 7 days
  },
  providers: [
    CredentialsProvider({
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
          const user = await User.findOne({ email }).select("+password");

          if (!user || !user.isActive || !user.password) {
            return null;
          }

          const isPasswordCorrect = await bcrypt.compare(credentials.password, user.password);
          if (!isPasswordCorrect) {
            return null;
          }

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
        } catch (error) {
          console.error("[AUTH] Authorization error:", error instanceof Error ? error.message : error);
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
        token.lastChecked = Date.now();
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

          if (!fresh || !fresh.isActive) {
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
      if (token.isActive === false) {
        return { ...session, user: undefined } as unknown as typeof session;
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
      }
      return session;
    },
  },
  pages: {
    signIn: "/login",
  },
  secret: process.env.NEXTAUTH_SECRET,
};
