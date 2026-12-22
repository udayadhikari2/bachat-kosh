/**
 * Strictly READ-ONLY MongoDB Local Backup Utility (Lossless EJSON).
 * Never alters, writes, or deletes any record in the source database.
 *
 * Usage:
 *   npm run db:backup
 *   npx tsx scripts/backup-db.ts [--uri=<source-uri>] [--dir=db-backups/custom-name]
 */

import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import mongoose from "mongoose";
import { EJSON } from "bson";
import { ensureReliableDns } from "@/lib/db";

dotenv.config();

async function runBackup() {
  ensureReliableDns();

  const args = process.argv.slice(2);
  const uriArg = args.find((a) => a.startsWith("--uri="))?.slice(6);
  const dirArg = args.find((a) => a.startsWith("--dir="))?.slice(6);
  const mongoUrl = uriArg || process.env.MONGO_URL;

  if (!mongoUrl) {
    console.error("MONGO_URL is required (or pass --uri=...).");
    process.exit(1);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outDir = path.resolve(dirArg || path.join("db-backups", stamp));
  fs.mkdirSync(outDir, { recursive: true });

  console.log("Connecting in READ-ONLY mode (secondaryPreferred)...");
  await mongoose.connect(mongoUrl, {
    readPreference: "secondaryPreferred",
    serverSelectionTimeoutMS: 20000,
  });

  const db = mongoose.connection.db;
  if (!db) throw new Error("Database handle unavailable.");

  const collections = await db.listCollections({}, { nameOnly: true }).toArray();
  const collectionNames = collections
    .map((c) => c.name)
    .filter((name) => !name.startsWith("system."))
    .sort();

  const manifest: {
    createdAt: string;
    databaseName: string;
    totalDocuments: number;
    collections: Array<{ name: string; count: number; file: string; sha256: string; bytes: number }>;
  } = {
    createdAt: new Date().toISOString(),
    databaseName: db.databaseName,
    totalDocuments: 0,
    collections: [],
  };

  console.log(`Backing up database "${db.databaseName}" -> ${outDir}\n`);

  for (const name of collectionNames) {
    const docs = await db.collection(name).find({}).toArray();
    const serialized = EJSON.stringify(docs, undefined, 2, { relaxed: false });
    const fileName = `${name}.ejson`;
    const filePath = path.join(outDir, fileName);
    fs.writeFileSync(filePath, serialized, "utf-8");

    const sha256 = crypto.createHash("sha256").update(serialized).digest("hex");
    const bytes = Buffer.byteLength(serialized, "utf-8");

    manifest.collections.push({ name, count: docs.length, file: fileName, sha256, bytes });
    manifest.totalDocuments += docs.length;

    console.log(`  [OK] ${name.padEnd(22)} ${String(docs.length).padStart(6)} docs  (${(bytes / 1024).toFixed(1)} KB)`);
  }

  fs.writeFileSync(path.join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf-8");

  console.log(`\nBackup complete: ${manifest.totalDocuments} total documents across ${collectionNames.length} collections.`);
  console.log(`Saved to: ${outDir}`);
  console.log(`To restore locally into a test DB:`);
  console.log(`  npm run db:restore -- --from="${outDir}" --target="mongodb://127.0.0.1:27017/hamro-bachat-local"`);

  await mongoose.disconnect();
}

runBackup().catch((err) => {
  console.error("Backup failed:", err);
  process.exit(1);
});
