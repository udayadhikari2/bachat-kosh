import crypto from "crypto";

const ALGO = "aes-256-gcm";
const PREFIX = "v1";

function deriveKey(): Buffer {
  const raw =
    process.env.SMTP_ENCRYPTION_KEY ||
    process.env.NEXTAUTH_SECRET ||
    "hamro-bachat-local-dev-smtp-key-change-me";
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function encryptSecret(plaintext: string): string {
  const clean = String(plaintext || "").trim();
  if (!clean) return "";
  const key = deriveKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(payload?: string | null): string {
  if (!payload) return "";
  const parts = String(payload).split(":");
  if (parts.length !== 4 || parts[0] !== PREFIX) {
    throw new Error("Invalid encrypted SMTP credential format.");
  }
  const [, ivHex, tagHex, dataHex] = parts;
  const key = deriveKey();
  const decipher = crypto.createDecipheriv(ALGO, key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function maskSecret(plaintext?: string | null): string {
  const clean = String(plaintext || "").trim();
  if (!clean) return "";
  const tail = clean.length >= 4 ? clean.slice(-4) : "••••";
  return `•••• •••• •••• ${tail}`;
}

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}
