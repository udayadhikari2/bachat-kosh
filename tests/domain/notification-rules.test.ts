import { describe, it, expect } from "vitest";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  getLoanReminderBucket,
  resolveNotificationSettings,
} from "@/lib/services/notification-service";

describe("notification-service policy & auto-reminder milestones", () => {
  it("defaults to privacy-first loan broadcast (OFF) while enabling reports & personal reminders", () => {
    const resolved = resolveNotificationSettings(undefined);
    expect(resolved).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
    expect(resolved.broadcastLoanDisbursedToAll).toBe(false);
    expect(resolved.broadcastMonthlyReportPublished).toBe(true);
    expect(resolved.autoMonthlyDepositReminder).toBe(true);
    expect(resolved.autoLoanDueReminder).toBe(true);
    expect(resolved.loanReminderDaysBefore).toBe(15);
  });

  it("respects explicit admin opt-in for broadcasting loans & clamps reminder lead days", () => {
    const resolved = resolveNotificationSettings({
      broadcastLoanDisbursedToAll: true,
      loanReminderDaysBefore: 999,
    });
    expect(resolved.broadcastLoanDisbursedToAll).toBe(true);
    expect(resolved.loanReminderDaysBefore).toBe(60);
  });

  it("classifies loan due reminder buckets accurately without false alarms", () => {
    expect(getLoanReminderBucket(30, 15)).toBeNull();
    expect(getLoanReminderBucket(15, 15)).toBe("DUE_SOON");
    expect(getLoanReminderBucket(7, 15)).toBe("DUE_7D");
    expect(getLoanReminderBucket(3, 15)).toBe("DUE_3D");
    expect(getLoanReminderBucket(0, 15)).toBe("DUE_3D");
    expect(getLoanReminderBucket(-1, 15)).toBe("OVERDUE");
  });
});
