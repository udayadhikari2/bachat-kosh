/**
 * Safe MongoDB Backup Restore Utility (Lossless EJSON).
 *
 * SAFETY GUARD: Refuses to restore into ANY non-localhost URI unless
 * `--allow-remote --confirm-wipe` are both explicitly passed.
 *
 * Usage (Local Clone):
 *   npm run db:restore -- --from="db-backups/<timestamp>" --target="mongodb://127.0.0.1:27017/hamro-bachat-local"
 */

import fs from "fs";
import path from "path";
import crypto from "crypto";
import mongoose from "mongoose";
import { EJSON } from "bson";
import { ensureReliableDns } from "@/lib/db";

interface Manifest {
  createdAt: string;
  databaseName: string;
  totalDocuments: number;
  collections: Array<{ name: string; count: number; file: string; sha256: string }>;
}

function isLocalMongoUri(uri: string): boolean {
  return /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(uri.trim());
}

async function runRestore() {
  const args = process.argv.slice(2);
  const fromArg = args.find((a) => a.startsWith("--from="))?.slice(7);
  const targetArg = args.find((a) => a.startsWith("--target="))?.slice(9);
  const allowRemote = args.includes("--allow-remote");
  const confirmWipe = args.includes("--confirm-wipe");

  if (!fromArg || !targetArg) {
    console.error('Usage: npm run db:restore -- --from="db-backups/<timestamp>" --target="mongodb://127.0.0.1:27017/hamro-bachat-local"');
    process.exit(1);
  }

  if (!isLocalMongoUri(targetArg) && !(allowRemote && confirmWipe)) {
    console.error("REFUSED: Target URI is NOT localhost (127.0.0.1/localhost).");
    console.error("To protect live production data, restoring to a remote cluster requires BOTH --allow-remote AND --confirm-wipe.");
    process.exit(1);
  }

  const backupDir = path.resolve(fromArg);
  const manifestPath = path.join(backupDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    console.error(`manifest.json not found in ${backupDir}`);
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8")) as Manifest;

  // Verify SHA-256 checksums before touching target DB
  console.log(`Verifying checksums for backup from ${manifest.createdAt}...`);
  const parsedCollections: Array<{ name: string; docs: Record<string, unknown>[]; expectedCount: number }> = [];

  for (const col of manifest.collections) {
    const filePath = path.join(backupDir, col.file);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing backup file: ${filePath}`);
    }
    const raw = fs.readFileSync(filePath, "utf-8");
    const actualHash = crypto.createHash("sha256").update(raw).digest("hex");
    if (actualHash !== col.sha256) {
      throw new Error(`Checksum mismatch on ${col.file}! Aborting restore.`);
    }
    const docs = EJSON.parse(raw, { relaxed: false }) as Record<string, unknown>[];
    if (docs.length !== col.count) {
      throw new Error(`Document count mismatch in ${col.file}: expected ${col.count}, got ${docs.length}`);
    }
    parsedCollections.push({ name: col.name, docs, expectedCount: col.count });
  }
  console.log("All checksums verified OK.\n");

  if (!isLocalMongoUri(targetArg)) {
    ensureReliableDns();
  }

  await mongoose.connect(targetArg, { serverSelectionTimeoutMS: 20000 });
  const db = mongoose.connection.db;
  if (!db) throw new Error("Target database handle unavailable.");

  console.log(`Restoring into target database "${db.databaseName}"...\n`);

  for (const { name, docs, expectedCount } of parsedCollections) {
    const collection = db.collection(name);
    await collection.deleteMany({});
    if (docs.length > 0) {
      await collection.insertMany(docs, { ordered: false });
    }
    const verifyCount = await collection.countDocuments();
    const ok = verifyCount === expectedCount ? "OK" : "MISMATCH";
    console.log(`  [${ok}] ${name.padEnd(22)} ${String(verifyCount).padStart(6)} / ${expectedCount} docs restored`);
    if (verifyCount !== expectedCount) {
      throw new Error(`Post-restore count mismatch on ${name}`);
    }
  }

  console.log(`\nRestore complete & verified: ${manifest.totalDocuments} documents restored into "${db.databaseName}".`);
  await mongoose.disconnect();
}

runRestore().catch((err) => {
  console.error("Restore failed:", err);
  process.exit(1);
});
