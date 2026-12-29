/**
 * Strictly READ-ONLY Financial & Data Integrity Diagnostic Script.
 * Connects to MONGO_URL (or --uri=<mongo-uri>) and NEVER modifies any collection.
 *
 * Usage:
 *   npx tsx scripts/audit-integrity.ts [--out=audit-snapshots/baseline.json]
 */

import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { ensureReliableDns } from "@/lib/db";
import Organization from "@/lib/models/Organization";
import User from "@/lib/models/User";
import Deposit from "@/lib/models/Deposit";
import Loan from "@/lib/models/Loan";
import BankLedger from "@/lib/models/BankLedger";
import AdvanceAdjustment from "@/lib/models/AdvanceAdjustment";
import { compareNepaliMonths, getPreviousNepaliMonth } from "@/lib/domain/nepali-date";
import { calculateLoanStats } from "@/lib/domain/loan-math";

dotenv.config();

async function runAudit() {
  const args = process.argv.slice(2);
  const outArg = args.find((a) => a.startsWith("--out="))?.slice(6);
  const uriArg = args.find((a) => a.startsWith("--uri="))?.slice(6);
  const mongoUrl = uriArg || process.env.MONGO_URL;

  if (!mongoUrl) {
    console.error("MONGO_URL is required (or pass --uri=...).");
    process.exit(1);
  }

  ensureReliableDns(true);
  await mongoose.connect(mongoUrl);
  console.log("Connected (READ-ONLY audit mode). Scanning collections...\n");

  const orgs = await Organization.find({}).lean();
  const report: Record<string, unknown> = {
    generatedAt: new Date().toISOString(),
    organizations: [],
  };

  for (const org of orgs) {
    const orgId = org._id;
    const [users, deposits, loans, ledgers, adjustments] = await Promise.all([
      User.find({ organizationId: orgId }).select("name accountNumber role isActive advanceBalance").lean(),
      Deposit.find({ organizationId: orgId, status: "APPROVED" })
        .select("userId amount advancedPayment creditUsed fineApplied month depositType")
        .lean(),
      Loan.find({ organizationId: orgId }).lean(),
      BankLedger.find({ organizationId: orgId }).lean(),
      AdvanceAdjustment.find({ organizationId: orgId }).select("userId delta").lean(),
    ]);

    // 1. Check User.advanceBalance vs raw approved deposits + verified loan ADVANCE payments + audited non-ledger adjustments
    const computedAdvance = new Map<string, number>();
    for (const d of deposits) {
      const uid = d.userId.toString();
      const delta = (d.advancedPayment || 0) - (d.creditUsed || 0);
      computedAdvance.set(uid, (computedAdvance.get(uid) || 0) + delta);
    }
    for (const l of loans) {
      if (l.status === "DELETED" || l.status === "REJECTED") continue;
      const uid = l.userId.toString();
      for (const p of l.payments || []) {
        if (p.verified && p.type === "ADVANCE") {
          computedAdvance.set(uid, (computedAdvance.get(uid) || 0) + (p.amount || 0));
        }
      }
    }
    for (const adj of adjustments) {
      const uid = adj.userId.toString();
      computedAdvance.set(uid, (computedAdvance.get(uid) || 0) + (adj.delta || 0));
    }

    const advanceMismatches = [];
    for (const u of users) {
      const expected = computedAdvance.get(u._id.toString()) || 0;
      const stored = u.advanceBalance || 0;
      if (Math.abs(expected - stored) > 0.01) {
        advanceMismatches.push({
          userId: u._id.toString(),
          name: u.name,
          accountNumber: u.accountNumber,
          storedAdvanceBalance: stored,
          computedAdvanceBalance: expected,
          diff: stored - expected,
        });
      }
    }

    // 2. Check BankLedger continuity (prev.closingBalance === next.openingBalance)
    const sortedLedgers = [...ledgers].sort((a, b) => compareNepaliMonths(a.month, b.month));
    const ledgerByMonth = new Map(sortedLedgers.map((l) => [l.month, l]));
    const ledgerGaps = [];
    for (const l of sortedLedgers) {
      const prevMonth = getPreviousNepaliMonth(l.month);
      const prev = ledgerByMonth.get(prevMonth);
      if (prev && Math.abs((prev.closingBalance || 0) - (l.openingBalance || 0)) > 0.01) {
        ledgerGaps.push({
          month: l.month,
          openingBalance: l.openingBalance,
          prevMonth,
          prevClosingBalance: prev.closingBalance,
          diff: (l.openingBalance || 0) - (prev.closingBalance || 0),
        });
      }
    }

    // 3. Check Loan balanceAmount vs verified principalPaid
    const loanMismatches = [];
    for (const l of loans) {
      if (l.status === "DELETED" || l.status === "REJECTED") continue;
      const stats = calculateLoanStats(l, undefined, { rateHistory: org.rateHistory || [] });
      if (Math.abs(stats.principalOutstanding - (l.balanceAmount || 0)) > 0.01) {
        loanMismatches.push({
          loanId: l._id.toString(),
          status: l.status,
          storedBalanceAmount: l.balanceAmount,
          verifiedPrincipalOutstanding: stats.principalOutstanding,
          pendingUnverifiedTotal: stats.pendingUnverifiedTotal,
        });
      }
    }

    // 4. Check duplicate monthly deposits
    const monthlySeen = new Map<string, number>();
    for (const d of deposits) {
      if (d.depositType !== "MONTHLY") continue;
      const key = `${d.userId.toString()}::${d.month.toLowerCase()}`;
      monthlySeen.set(key, (monthlySeen.get(key) || 0) + 1);
    }
    const duplicateMonthlyDeposits = Array.from(monthlySeen.entries())
      .filter(([, count]) => count > 1)
      .map(([key, count]) => ({ key, count }));

    const orgSummary = {
      organizationId: orgId.toString(),
      name: org.name,
      counts: {
        users: users.length,
        approvedDeposits: deposits.length,
        loans: loans.length,
        ledgers: ledgers.length,
      },
      advanceMismatches,
      ledgerGaps,
      loanMismatches,
      duplicateMonthlyDeposits,
    };

    (report.organizations as unknown[]).push(orgSummary);
    console.log(`Org: ${org.name} (${orgId})`);
    console.log(`  Users: ${users.length} | Approved Deposits: ${deposits.length} | Loans: ${loans.length} | Ledgers: ${ledgers.length}`);
    console.log(`  Advance Balance Mismatches : ${advanceMismatches.length}`);
    console.log(`  BankLedger Continuity Gaps : ${ledgerGaps.length}`);
    console.log(`  Loan Balance Mismatches    : ${loanMismatches.length}`);
    console.log(`  Duplicate Monthly Deposits : ${duplicateMonthlyDeposits.length}\n`);
  }

  if (outArg) {
    const targetPath = path.resolve(outArg);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, JSON.stringify(report, null, 2), "utf-8");
    console.log(`Saved snapshot to ${targetPath}`);
  }

  await mongoose.disconnect();
}

runAudit().catch((err) => {
  console.error("Audit failed:", err);
  process.exit(1);
});
