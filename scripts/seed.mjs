/**
 * Safe, idempotent Developer account bootstrap script.
 * Usage: node scripts/seed.mjs --confirm [--allow-prod]
 */

import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";

dotenv.config();

const args = new Set(process.argv.slice(2));
if (!args.has("--confirm")) {
  console.error("Refusing to run without --confirm flag.");
  process.exit(1);
}

if (process.env.NODE_ENV === "production" && !args.has("--allow-prod")) {
  console.error("Refusing to run in production without --allow-prod --confirm.");
  process.exit(1);
}

const MONGO_URL = process.env.MONGO_URL;
if (!MONGO_URL) {
  console.error("MONGO_URL is not defined in .env");
  process.exit(1);
}

const DEV_EMAIL = (process.env.SEED_DEV_EMAIL || "dev@bachat.com").toLowerCase().trim();
const DEV_PASSWORD = process.env.SEED_DEV_PASSWORD;
if (!DEV_PASSWORD || DEV_PASSWORD.length < 8) {
  console.error("Set SEED_DEV_PASSWORD (min 8 chars) in environment before seeding.");
  process.exit(1);
}

const userSchema = new mongoose.Schema({
  name: String,
  nickname: String,
  email: { type: String, unique: true },
  password: String,
  role: String,
  accountNumber: String,
  isLoanApprover: { type: Boolean, default: false },
  isSecondaryAdmin: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  isMinor: { type: Boolean, default: false },
  advanceBalance: { type: Number, default: 0 },
  familyMembers: { type: Array, default: [] },
});

const User = mongoose.models.User || mongoose.model("User", userSchema);

async function seed() {
  try {
    await mongoose.connect(MONGO_URL);
    const existing = await User.findOne({ email: DEV_EMAIL });
    if (existing) {
      console.log(`Developer already exists: ${DEV_EMAIL}`);
    } else {
      const hashedPassword = await bcrypt.hash(DEV_PASSWORD, 12);
      await User.create({
        name: "Super Developer",
        nickname: "Dev",
        email: DEV_EMAIL,
        password: hashedPassword,
        role: "DEVELOPER",
        accountNumber: "DEV-001",
        isLoanApprover: false,
        isSecondaryAdmin: false,
        isActive: true,
        isMinor: false,
        advanceBalance: 0,
        familyMembers: [],
      });
      console.log(`Developer created: ${DEV_EMAIL}`);
    }
    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error("Seed failed:", error);
    process.exit(1);
  }
}

seed();
