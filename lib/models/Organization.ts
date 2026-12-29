import mongoose, { Schema, Document } from "mongoose";

export interface IRateRevision {
  _id?: mongoose.Types.ObjectId;
  effectiveFrom: Date;
  effectiveBsDate: string;
  interestRate: number;
  penaltyRate: number;
  serviceChargeRate: number;
  renewalChargeRate: number;
  remarks?: string;
  createdBy?: mongoose.Types.ObjectId;
  createdAt: Date;
}

export interface INotificationSettings {
  broadcastLoanDisbursedToAll: boolean;
  broadcastMonthlyReportPublished: boolean;
  broadcastRateRevisionToAll: boolean;
  autoMonthlyDepositReminder: boolean;
  autoLoanDueReminder: boolean;
  loanReminderDaysBefore: number;
}

export interface IPublishedAudit {
  latestPublishedMonth?: string;
  latestPublishedYear?: number;
  publishedAt?: Date;
  publishedBy?: mongoose.Types.ObjectId;
  history?: Array<{
    monthStr: string;
    publishedAt: Date;
    publishedBy?: mongoose.Types.ObjectId;
  }>;
}

export interface ISmtpConfig {
  enabled: boolean;
  provider: "GOOGLE" | "CUSTOM";
  host: string;
  port: number;
  secure: boolean;
  user: string;
  /** AES-256-GCM encrypted Google App Password / SMTP secret (select: false) */
  authPassEncrypted?: string;
  fromName: string;
  replyTo?: string;
  lastTestedAt?: Date;
  lastTestStatus?: "OK" | "FAILED";
  lastTestMessage?: string;
}

export interface IEmailSettings {
  depositNotifications: boolean;
  loanNotifications: boolean;
  loanDueReminders: boolean;
  depositReminders: boolean;
  auditReportEmails: boolean;
  rateRevisionEmails: boolean;
  welcomeEmails: boolean;
  birthdayWishes: boolean;
  birthdayCustomMessage?: string;
  familyLinkEmails: boolean;
  minorAge16Alerts: boolean;
  adminPendingAlerts: boolean;
  dailyQuotaLimit: number;
}

export type EmailLayoutPreset = "MODERN" | "CLASSIC" | "MINIMAL" | "FESTIVE";
export type EmailHeaderStyle = "SOLID" | "SOFT" | "WHITE";

export interface IEmailTemplateConfig {
  layout: EmailLayoutPreset;
  brandColor: string;
  headerStyle: EmailHeaderStyle;
  logoUrl?: string;
  tagline?: string;
  greetingPrefix?: string;
  footerText?: string;
  portalBaseUrl?: string;
  depositButtonUrl?: string;
  loanButtonUrl?: string;
  reportButtonUrl?: string;
  dashboardButtonUrl?: string;
  loginButtonUrl?: string;
  showDualDates: boolean;
  showPortalButton: boolean;
}

export interface IOrganization extends Document {
  name: string;
  bankDetails: {
    accountNo: string;
    accountName: string;
    bankName: string;
  };
  bankQr?: string;
  /** Custom system & PWA logo URL (uploaded in Settings -> Organization Rules) */
  logoUrl?: string;
  config: {
    monthlyDepositAmount: number;
    lateFee: number;
    interestRate: number;
    penaltyRate: number;
    deadlineDay: number;
    renewalPeriod: number;
    serviceChargeRate: number;
    renewalChargeRate: number;
    showLiquidityWarning: boolean;
    liquidityReservePercentage: number;
  };
  rateHistory?: IRateRevision[];
  notificationSettings?: INotificationSettings;
  publishedAudit?: IPublishedAudit;
  smtpConfig?: ISmtpConfig;
  emailSettings?: IEmailSettings;
  emailTemplateConfig?: IEmailTemplateConfig;
  financials?: {
    initialMonthlyCollection: number;
    initialDelayedFine: number;
    initialServiceCharge: number;
    initialBankInterest: number;
    initialLoanInterest: number;
    initialNav: number;
    initialMiscellaneous: number;
    initialAdvancedPayment?: number;
    initialBankCharges?: number;
    initialExpenditure?: number;
    initialOpeningBalance?: number;
    initialOpeningMonth?: string;
    initialOpeningYear?: number;
    isFrameworkLocked?: boolean;
  };
  adminId?: mongoose.Types.ObjectId;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const OrganizationSchema: Schema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    bankDetails: {
      accountNo: { type: String, required: true, trim: true },
      accountName: { type: String, required: true, trim: true },
      bankName: { type: String, required: true, trim: true },
    },
    bankQr: { type: String },
    logoUrl: { type: String, default: "" },
    config: {
      monthlyDepositAmount: { type: Number, default: 1000 },
      lateFee: { type: Number, default: 30 },
      interestRate: { type: Number, default: 12 },
      penaltyRate: { type: Number, default: 20 },
      deadlineDay: { type: Number, default: 30 },
      renewalPeriod: { type: Number, default: 180 },
      serviceChargeRate: { type: Number, default: 0.5 },
      renewalChargeRate: { type: Number, default: 0.5 },
      showLiquidityWarning: { type: Boolean, default: false },
      liquidityReservePercentage: { type: Number, default: 10 },
    },
    rateHistory: [
      {
        effectiveFrom: { type: Date, required: true },
        effectiveBsDate: { type: String, required: true },
        interestRate: { type: Number, required: true },
        penaltyRate: { type: Number, required: true },
        serviceChargeRate: { type: Number, required: true },
        renewalChargeRate: { type: Number, required: true },
        remarks: { type: String },
        createdBy: { type: Schema.Types.ObjectId, ref: "User" },
        createdAt: { type: Date, default: Date.now },
      },
    ],
    notificationSettings: {
      broadcastLoanDisbursedToAll: { type: Boolean, default: false },
      broadcastMonthlyReportPublished: { type: Boolean, default: true },
      broadcastRateRevisionToAll: { type: Boolean, default: true },
      autoMonthlyDepositReminder: { type: Boolean, default: true },
      autoLoanDueReminder: { type: Boolean, default: true },
      loanReminderDaysBefore: { type: Number, default: 15 },
    },
    publishedAudit: {
      latestPublishedMonth: { type: String, default: "" },
      latestPublishedYear: { type: Number, default: 0 },
      publishedAt: { type: Date },
      publishedBy: { type: Schema.Types.ObjectId, ref: "User" },
      history: [
        {
          monthStr: { type: String, required: true },
          publishedAt: { type: Date, default: Date.now },
          publishedBy: { type: Schema.Types.ObjectId, ref: "User" },
        },
      ],
    },
    smtpConfig: {
      enabled: { type: Boolean, default: false },
      provider: { type: String, enum: ["GOOGLE", "CUSTOM"], default: "GOOGLE" },
      host: { type: String, default: "smtp.gmail.com", trim: true },
      port: { type: Number, default: 465 },
      secure: { type: Boolean, default: true },
      user: { type: String, default: "", lowercase: true, trim: true },
      authPassEncrypted: { type: String, select: false },
      fromName: { type: String, default: "", trim: true },
      replyTo: { type: String, default: "", lowercase: true, trim: true },
      lastTestedAt: { type: Date },
      lastTestStatus: { type: String, enum: ["OK", "FAILED"] },
      lastTestMessage: { type: String },
    },
    emailSettings: {
      depositNotifications: { type: Boolean, default: true },
      loanNotifications: { type: Boolean, default: true },
      loanDueReminders: { type: Boolean, default: true },
      depositReminders: { type: Boolean, default: true },
      auditReportEmails: { type: Boolean, default: true },
      rateRevisionEmails: { type: Boolean, default: true },
      welcomeEmails: { type: Boolean, default: true },
      birthdayWishes: { type: Boolean, default: true },
      birthdayCustomMessage: { type: String, default: "" },
      familyLinkEmails: { type: Boolean, default: true },
      minorAge16Alerts: { type: Boolean, default: true },
      adminPendingAlerts: { type: Boolean, default: true },
      dailyQuotaLimit: { type: Number, default: 450 },
    },
    emailTemplateConfig: {
      layout: {
        type: String,
        enum: ["MODERN", "CLASSIC", "MINIMAL", "FESTIVE"],
        default: "MODERN",
      },
      brandColor: { type: String, default: "#059669" },
      headerStyle: {
        type: String,
        enum: ["SOLID", "SOFT", "WHITE"],
        default: "SOLID",
      },
      logoUrl: { type: String, default: "" },
      tagline: { type: String, default: "Community Savings & Credit Cooperative" },
      greetingPrefix: { type: String, default: "Namaste {{name}}," },
      footerText: { type: String, default: "" },
      portalBaseUrl: { type: String, default: "https://bachat-kosh.vercel.app" },
      depositButtonUrl: { type: String, default: "" },
      loanButtonUrl: { type: String, default: "" },
      reportButtonUrl: { type: String, default: "" },
      dashboardButtonUrl: { type: String, default: "" },
      loginButtonUrl: { type: String, default: "" },
      showDualDates: { type: Boolean, default: true },
      showPortalButton: { type: Boolean, default: true },
    },
    financials: {
      initialMonthlyCollection: { type: Number, default: 0 },
      initialDelayedFine: { type: Number, default: 0 },
      initialServiceCharge: { type: Number, default: 0 },
      initialBankInterest: { type: Number, default: 0 },
      initialLoanInterest: { type: Number, default: 0 },
      initialNav: { type: Number, default: 0 },
      initialMiscellaneous: { type: Number, default: 0 },
      initialAdvancedPayment: { type: Number, default: 0 },
      initialBankCharges: { type: Number, default: 0 },
      initialExpenditure: { type: Number, default: 0 },
      initialOpeningBalance: { type: Number, default: 0 },
      initialOpeningMonth: { type: String, default: "" },
      initialOpeningYear: { type: Number, default: 0 },
      isFrameworkLocked: { type: Boolean, default: false },
    },
    adminId: { type: Schema.Types.ObjectId, ref: "User" },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

OrganizationSchema.index({ isActive: 1, createdAt: -1 });

export default (mongoose.models.Organization as mongoose.Model<IOrganization>) ||
  mongoose.model<IOrganization>("Organization", OrganizationSchema);
