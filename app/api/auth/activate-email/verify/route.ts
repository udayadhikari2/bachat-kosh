import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import connectDB from "@/lib/db";
import User from "@/lib/models/User";
import Organization from "@/lib/models/Organization";
import { verifyAndConsumeEmailOtp } from "@/lib/services/otp-service";
import { sendRawOrgEmail } from "@/lib/email/email-service";
import { getOrgMailContext } from "@/lib/email/transporter";
import { buildActivatedWelcomeProfileEmail } from "@/lib/email/templates";

/**
 * First-Login Email Activation — Step 2:
 * Verifies password + 6-digit OTP, marks `emailVerified = true`,
 * and dispatches the Welcome Note from the cooperative with the member's
 * Name, Account Number, Login Email (Username), and Profile Information for future reference!
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = String(body?.email || "").trim().toLowerCase();
    const password = String(body?.password || "");
    const otp = String(body?.otp || "").trim();

    if (!email || !password || !otp) {
      return NextResponse.json(
        { success: false, error: "Email, password, and 6-digit OTP are required." },
        { status: 400 }
      );
    }

    await connectDB();
    const user = await User.findOne({ email, isMinor: { $ne: true }, isActive: true }).select(
      "+password _id name nickname email accountNumber phoneNumber committeeRole joinedMonth organizationId emailVerified"
    );

    if (!user || !user.password) {
      return NextResponse.json(
        { success: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const passOk = await bcrypt.compare(password, user.password);
    if (!passOk) {
      return NextResponse.json(
        { success: false, error: "Invalid email or password." },
        { status: 401 }
      );
    }

    if (!user.emailVerified) {
      const verifyRes = await verifyAndConsumeEmailOtp({
        email: user.email,
        purpose: "FIRST_LOGIN_ACTIVATION",
        code: otp,
      });
      if (!verifyRes.success) {
        return NextResponse.json({ success: false, error: verifyRes.error }, { status: 400 });
      }

      user.emailVerified = true;
      user.emailVerifiedAt = new Date();
      await user.save();

      // Send official Welcome & Profile Credentials Summary email from Organization!
      if (user.organizationId) {
        try {
          const [ctx, orgDoc] = await Promise.all([
            getOrgMailContext(user.organizationId.toString()),
            Organization.findById(user.organizationId)
              .select("name config.monthlyDepositAmount bankDetails")
              .lean(),
          ]);

          if (ctx) {
            const welcome = buildActivatedWelcomeProfileEmail({
              orgName: ctx.orgName,
              templateConfig: ctx.templateConfig,
              memberName: user.name,
              nickname: user.nickname,
              accountNumber: user.accountNumber,
              email: user.email,
              phoneNumber: user.phoneNumber,
              committeeRole: user.committeeRole,
              monthlyDepositAmount: orgDoc?.config?.monthlyDepositAmount ?? 1000,
              joinedMonth: user.joinedMonth,
              bankName: orgDoc?.bankDetails?.bankName,
              bankAccountNo: orgDoc?.bankDetails?.accountNo,
            });

            await sendRawOrgEmail({
              organizationId: ctx.organizationId,
              context: ctx,
              to: user.email,
              recipientUserId: user._id.toString(),
              category: "WELCOME",
              subject: welcome.subject,
              html: welcome.html,
              text: welcome.text,
              dedupeKey: `welcome-activated:${user._id.toString()}:${user.email}`,
              bypassQuota: true,
            });
          }
        } catch {
          // Non-blocking welcome email
        }
      }
    }

    return NextResponse.json({
      success: true,
      message: "Email verified & account activated! A welcome profile email has been sent to you.",
    });
  } catch (error) {
    console.error("[ACTIVATE_EMAIL_VERIFY_ERROR]:", error);
    return NextResponse.json(
      { success: false, error: "Could not verify activation OTP." },
      { status: 500 }
    );
  }
}
