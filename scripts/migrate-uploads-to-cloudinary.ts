/**
 * Safe Migration Script: Uploads legacy local `public/uploads/*` member images to Cloudinary
 * and updates matching `User.profileImage` and `User.identityDocument` URLs.
 *
 * DRY-RUN BY DEFAULT! Never writes to DB unless `--apply --confirm` are both provided.
 * Usage:
 *   npx tsx scripts/migrate-uploads-to-cloudinary.ts                   (dry-run)
 *   npx tsx scripts/migrate-uploads-to-cloudinary.ts --apply --confirm (live write)
 */

import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import User from "@/lib/models/User";
import { isCloudinaryConfigured, uploadBufferToCloudinary } from "@/lib/services/storage";

dotenv.config();

async function migrate() {
  const args = new Set(process.argv.slice(2));
  const shouldApply = args.has("--apply") && args.has("--confirm");

  if (!process.env.MONGO_URL) {
    console.error("MONGO_URL is required.");
    process.exit(1);
  }
  if (!isCloudinaryConfigured()) {
    console.error("CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required.");
    process.exit(1);
  }

  console.log(shouldApply ? "MODE: APPLY (will upload & update DB)" : "MODE: DRY-RUN (read-only preview)");
  await mongoose.connect(process.env.MONGO_URL);

  const users = await User.find({
    $or: [
      { profileImage: { $regex: "^/uploads/" } },
      { identityDocument: { $regex: "^/uploads/" } },
    ],
  }).select("name organizationId profileImage identityDocument");

  console.log(`Found ${users.length} users referencing local /uploads/* files.\n`);

  let migratedCount = 0;
  let missingCount = 0;

  for (const user of users) {
    const orgSeg = user.organizationId ? user.organizationId.toString() : "global";

    for (const field of ["profileImage", "identityDocument"] as const) {
      const currentVal = user[field];
      if (!currentVal || !currentVal.startsWith("/uploads/")) continue;

      const safeFilename = path.basename(currentVal);
      const localPath = path.join(process.cwd(), "public", "uploads", safeFilename);

      if (!fs.existsSync(localPath)) {
        console.warn(`  [MISSING] ${user.name} (${field}): ${localPath}`);
        missingCount++;
        continue;
      }

      if (!shouldApply) {
        console.log(`  [DRY-RUN] Would upload ${safeFilename} for ${user.name} (${field})`);
        migratedCount++;
        continue;
      }

      const buffer = fs.readFileSync(localPath);
      const category = field === "profileImage" ? "profiles" : "documents";
      const url = await uploadBufferToCloudinary(buffer, {
        folder: `hamro-bachat/${orgSeg}/${category}`,
      });

      user[field] = url;
      await user.save();
      console.log(`  [MIGRATED] ${user.name} (${field}) -> ${url}`);
      migratedCount++;
    }
  }

  console.log(`\nSummary: ${migratedCount} files ${shouldApply ? "migrated" : "ready to migrate"}, ${missingCount} missing locally.`);
  await mongoose.disconnect();
}

migrate().catch((err) => {
  console.error("Migration error:", err);
  process.exit(1);
});
