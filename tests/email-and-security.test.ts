import { describe, expect, it } from "vitest";
import { encryptSecret, decryptSecret, maskSecret, sha256Hex } from "@/lib/email/crypto";
import { computeEmailRecipients } from "@/lib/email/recipient-resolver";
import { evaluateOtpQuota, MAX_OTP_PER_DAY } from "@/lib/services/otp-service";
import {
  buildActivatedWelcomeProfileEmail,
  buildDepositReceiptEmail,
  buildLoanPaymentEmail,
  buildLoanReminderEmail,
  buildOtpEmail,
  renderDynamicEmail,
} from "@/lib/email/templates";
import { SESSION_MAX_AGE_SECONDS } from "@/lib/auth-config";

describe("SMTP Secret Encryption (AES-256-GCM)", () => {
  it("encrypts and decrypts a Google App Password losslessly", () => {
    const raw = "abcd efgh ijkl mnop";
    const encrypted = encryptSecret(raw);
    expect(encrypted).toMatch(/^v1:/);
    expect(encrypted).not.toContain("abcd");
    expect(decryptSecret(encrypted)).toBe(raw);
    expect(maskSecret(raw)).toBe("•••• •••• •••• mnop");
  });

  it("produces deterministic SHA-256 hashes for OTPs", () => {
    expect(sha256Hex("a@b.com:FORGOT_PASSWORD:123456")).toBe(
      sha256Hex("a@b.com:FORGOT_PASSWORD:123456")
    );
    expect(sha256Hex("a@b.com:FORGOT_PASSWORD:123456")).not.toBe(
      sha256Hex("a@b.com:FORGOT_PASSWORD:654321")
    );
  });
});

describe("Minor Shared-Email & Family-Link CC Recipient Routing", () => {
  it("routes minor account emails to Parent/Guardian with minor banner and blocks minor security emails", () => {
    const res = computeEmailRecipients({
      target: {
        _id: "minor-1",
        name: "Aarav Adhikari",
        accountNumber: "800499",
        email: "parent@example.com",
        isMinor: true,
        isActive: true,
      },
      guardian: {
        _id: "parent-1",
        name: "Bijay Adhikari",
        email: "parent@example.com",
        isActive: true,
      },
      allowFamilyCc: true,
    });
    expect(res.to).toBe("parent@example.com");
    expect(res.cc).toEqual([]);
    expect(res.minorBanner).toContain("Aarav Adhikari");

    const blockedSec = computeEmailRecipients({
      target: {
        _id: "minor-1",
        name: "Aarav Adhikari",
        email: "parent@example.com",
        isMinor: true,
        isActive: true,
      },
      isSecurityEmail: true,
    });
    expect(blockedSec.to).toBeNull();
  });

  it("CCs linked adult family members when enabled and respects per-link / master CC disable", () => {
    const baseTarget = {
      _id: "u1",
      name: "Bijay",
      email: "bijay@example.com",
      isMinor: false,
      isActive: true,
      allowFamilyEmailCc: true,
      familyMembers: [
        { memberId: "u2", ccEmails: true },
        { memberId: "u3", ccEmails: false }, // Per-link CC OFF!
      ],
    };
    const linked = [
      {
        _id: "u2",
        name: "Apsana",
        email: "apsana@example.com",
        isMinor: false,
        isActive: true,
        allowFamilyEmailCc: true,
        familyMembers: [{ memberId: "u1", ccEmails: true }],
      },
      {
        _id: "u3",
        name: "Brother",
        email: "brother@example.com",
        isMinor: false,
        isActive: true,
        allowFamilyEmailCc: true,
        familyMembers: [{ memberId: "u1", ccEmails: true }],
      },
    ];

    const withCc = computeEmailRecipients({
      target: baseTarget,
      linkedMembers: linked,
      allowFamilyCc: true,
    });
    expect(withCc.to).toBe("bijay@example.com");
    expect(withCc.cc).toEqual(["apsana@example.com"]); // u3 excluded by per-link ccEmails=false

    // Master toggle OFF -> strictly individual!
    const masterOff = computeEmailRecipients({
      target: { ...baseTarget, allowFamilyEmailCc: false },
      linkedMembers: linked,
      allowFamilyCc: true,
    });
    expect(masterOff.to).toBe("bijay@example.com");
    expect(masterOff.cc).toEqual([]);

    // Security OTP emails NEVER CC family!
    const secEmail = computeEmailRecipients({
      target: baseTarget,
      linkedMembers: linked,
      allowFamilyCc: true,
      isSecurityEmail: true,
    });
    expect(secEmail.to).toBe("bijay@example.com");
    expect(secEmail.cc).toEqual([]);
  });
});

describe("OTP Daily Limit (Strict Max 5 Resends / Day)", () => {
  it("allows up to 5 sends per day with cooldown and blocks the 6th", () => {
    const t0 = new Date("2026-12-30T08:00:00Z");
    const first = evaluateOtpQuota(null, t0);
    expect(first.allowed).toBe(true);
    if (first.allowed) {
      expect(first.nextCount).toBe(1);
      expect(first.remainingAfter).toBe(MAX_OTP_PER_DAY - 1);
    }

    // Too fast (10s later) -> cooldown blocked
    const tooFast = evaluateOtpQuota({ sentCount: 1, lastSentAt: t0 }, new Date(t0.getTime() + 10_000));
    expect(tooFast.allowed).toBe(false);
    if (!tooFast.allowed) expect(tooFast.reason).toBe("COOLDOWN");

    // 60s later -> 2nd through 5th allowed
    const second = evaluateOtpQuota({ sentCount: 1, lastSentAt: t0 }, new Date(t0.getTime() + 60_000));
    expect(second.allowed).toBe(true);
    const fifth = evaluateOtpQuota({ sentCount: 4, lastSentAt: t0 }, new Date(t0.getTime() + 60_000));
    expect(fifth.allowed).toBe(true);
    if (fifth.allowed) expect(fifth.remainingAfter).toBe(0);

    // 6th attempt -> blocked by DAILY_LIMIT
    const sixth = evaluateOtpQuota({ sentCount: 5, lastSentAt: t0 }, new Date(t0.getTime() + 3600_000));
    expect(sixth.allowed).toBe(false);
    if (!sixth.allowed) expect(sixth.reason).toBe("DAILY_LIMIT");
  });
});

describe("Dynamic Email Templates & 24h Session Config", () => {
  it("enforces 24-hour session maxAge", () => {
    expect(SESSION_MAX_AGE_SECONDS).toBe(24 * 60 * 60);
  });

  it("renders dynamic brand color, layout, OTP box, and escapes HTML injection", () => {
    const out = renderDynamicEmail({
      orgName: "Hamro Bachat",
      templateConfig: {
        layout: "CLASSIC",
        brandColor: "#4f46e5",
        headerStyle: "SOLID",
        greetingPrefix: "Namaste {{name}},",
      },
      recipientName: "<script>alert(1)</script>",
      headline: "Test Receipt",
      introText: "Hello",
      otpCode: "654321",
    });
    expect(out.html).toContain("#4f46e5");
    expect(out.html).toContain("654321");
    expect(out.html).not.toContain("<script>");
    expect(out.html).toContain("&lt;script&gt;");
  });

  it("builds accurate Deposit, Loan Renewal vs Unchanged Duration, Reminder & OTP emails", () => {
    const dep = buildDepositReceiptEmail({
      orgName: "Hamro Bachat",
      memberName: "Apsana",
      accountNumber: "800417",
      month: "Mangsir 2083",
      baseAmount: 1000,
      fineApplied: 30,
      advanceAdded: 0,
      advanceUsed: 0,
      totalCashPaid: 1030,
      newAdvanceBalance: 0,
    });
    expect(dep.subject).toContain("Mangsir 2083");
    expect(dep.html).toContain("Rs. 1,030");

    const loanUnrenewed = buildLoanPaymentEmail({
      orgName: "Hamro Bachat",
      borrowerName: "Bijay",
      accountNumber: "800416",
      totalPaid: 5000,
      principalPaid: 0,
      interestPaid: 5000,
      penaltyPaid: 0,
      renewalFeePaid: 0,
      remainingPrincipal: 100000,
      isFullySettled: false,
      wasDurationRenewed: false,
      dueDate: new Date("2027-02-01"),
      paymentDate: new Date("2026-12-30"),
    });
    expect(loanUnrenewed.html).toContain("remains unchanged");

    const rem = buildLoanReminderEmail({
      orgName: "Hamro Bachat",
      borrowerName: "Bijay",
      accountNumber: "800416",
      principalBalance: 100000,
      accruedInterest: 4500,
      accruedPenalty: 0,
      renewalFee: 500,
      totalToRenew: 5000,
      totalToSettle: 104500,
      daysRemaining: 5,
      dueDate: new Date("2027-01-04"),
    });
    expect(rem.subject).toContain("5 Days Remaining");
    expect(rem.html).toContain("Rs. 1,04,500");

    const otpMail = buildOtpEmail({
      orgName: "Hamro Bachat",
      recipientName: "Bijay",
      otpCode: "112233",
      purpose: "FORGOT_PASSWORD",
      remainingToday: 4,
    });
    expect(otpMail.subject).toContain("112233");
    expect(otpMail.html).toContain("4 of 5");

    const actOtp = buildOtpEmail({
      orgName: "Hamro Bachat Kosh",
      recipientName: "Apsana",
      otpCode: "778899",
      purpose: "FIRST_LOGIN_ACTIVATION",
      remainingToday: 2,
    });
    expect(actOtp.subject).toContain("Activate Your Hamro Bachat Kosh Account");
    expect(actOtp.html).toContain("778899");

    const welcomeProfile = buildActivatedWelcomeProfileEmail({
      orgName: "Hamro Bachat Kosh",
      memberName: "Apsana Paudel",
      accountNumber: "800417",
      email: "apsana@example.com",
      phoneNumber: "9800000000",
      committeeRole: "Sadasya",
      monthlyDepositAmount: 1000,
      bankName: "NIC Asia",
      bankAccountNo: "1234567890",
    });
    expect(welcomeProfile.subject).toContain("#800417");
    expect(welcomeProfile.html).toContain("apsana@example.com");
    expect(welcomeProfile.html).toContain("Apsana Paudel");
  });
});
