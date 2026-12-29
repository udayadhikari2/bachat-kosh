/**
 * Safe Migration Helper: Switch `users.email_1` from global unique index
 * to a partial unique index `{ email: 1 }` where `{ isMinor: false }`.
 *
 * This allows Minor accounts (`isMinor: true`) to share their Parent/Guardian's
 * exact email address while preserving strict uniqueness for all adult/major accounts.
 *
 * Usage:
 *   npx tsx scripts/migrate-minor-email-index.ts          # Dry-run check (read-only)
 *   npx tsx scripts/migrate-minor-email-index.ts --apply  # Apply index migration
 */
import "dotenv/config";
import connectDB, { ensureReliableDns } from "../lib/db";
import User from "../lib/models/User";

async function main() {
  const apply = process.argv.includes("--apply");
  ensureReliableDns(true);
  await connectDB();

  const col = User.collection;
  const indexes = await col.indexes();
  console.log("Current users indexes:", indexes.map((i) => ({ name: i.name, key: i.key, unique: i.unique, partial: i.partialFilterExpression })));

  const missingIsMinorCount = await col.countDocuments({ isMinor: { $exists: false } });
  const duplicateAdultEmails = await col
    .aggregate([
      { $match: { isMinor: { $ne: true } } },
      { $group: { _id: "$email", count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ])
    .toArray();

  console.log(`Users missing explicit isMinor field: ${missingIsMinorCount}`);
  console.log(`Duplicate non-minor emails found: ${duplicateAdultEmails.length}`);

  if (duplicateAdultEmails.length > 0) {
    console.error("Cannot create partial unique index until duplicate non-minor emails are resolved:", duplicateAdultEmails);
    process.exit(1);
  }

  const legacyIdx = indexes.find(
    (i) => i.name === "email_1" && i.unique && !i.partialFilterExpression
  );
  const partialIdx = indexes.find(
    (i) =>
      i.key &&
      (i.key as Record<string, unknown>).email === 1 &&
      i.unique &&
      i.partialFilterExpression &&
      (i.partialFilterExpression as Record<string, unknown>).isMinor === false
  );

  if (partialIdx && !legacyIdx && missingIsMinorCount === 0) {
    console.log("Partial unique email index is already active and healthy.");
    process.exit(0);
  }

  if (!apply) {
    console.log("\n[DRY RUN] No changes made. Re-run with `--apply` to:");
    if (missingIsMinorCount > 0) console.log(`  1. Backfill isMinor: false on ${missingIsMinorCount} user(s) missing the field`);
    if (legacyIdx) console.log("  2. Drop legacy global unique index `email_1`");
    if (!partialIdx) console.log("  3. Create partial unique index `{ email: 1 }` with `{ isMinor: false }`");
    process.exit(0);
  }

  if (missingIsMinorCount > 0) {
    const res = await col.updateMany({ isMinor: { $exists: false } }, { $set: { isMinor: false } });
    console.log(`Backfilled isMinor: false on ${res.modifiedCount} user(s).`);
  }

  if (legacyIdx) {
    await col.dropIndex("email_1");
    console.log("Dropped legacy `email_1` index.");
  }

  if (!partialIdx) {
    await col.createIndex(
      { email: 1 },
      { name: "email_1", unique: true, partialFilterExpression: { isMinor: false } }
    );
    console.log("Created partial unique index `email_1` (unique where isMinor: false).");
  }

  console.log("Migration complete!");
  process.exit(0);
}

main().catch((err) => {
  console.error("Migration error:", err);
  process.exit(1);
});
