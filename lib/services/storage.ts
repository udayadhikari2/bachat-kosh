import { v2 as cloudinary } from "cloudinary";

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export type UploadCategory = "profiles" | "documents" | "proofs" | "qr" | "logos";

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );
}

function configureCloudinary() {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

const EXT_TO_MIME: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

function resolveMimeType(file: File): string {
  const raw = (file.type || "").toLowerCase().trim();
  if (ALLOWED_MIME_TYPES.has(raw)) return raw;
  const ext = (file.name || "").split(".").pop()?.toLowerCase() || "";
  return EXT_TO_MIME[ext] || raw;
}

export function validateImageFile(file: File): { valid: true; mimeType: string } | { valid: false; error: string } {
  if (!file || !(file instanceof File) || file.size === 0) {
    return { valid: false, error: "Empty or invalid file." };
  }
  const mimeType = resolveMimeType(file);
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return { valid: false, error: "Only JPG, PNG, and WebP images are allowed." };
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return { valid: false, error: "Image must be 5 MB or smaller." };
  }
  return { valid: true, mimeType };
}

export async function uploadBufferToCloudinary(
  buffer: Buffer,
  options: { folder: string; publicId?: string; mimeType?: string }
): Promise<string> {
  if (!isCloudinaryConfigured()) {
    // Safe fallback if Cloudinary env vars are not set yet (keeps Vercel serverless safe; never writes to public/uploads)
    if (buffer.byteLength > 3 * 1024 * 1024) {
      throw new Error("Screenshot is too large (over 3 MB). Please choose a smaller image.");
    }
    const mime = options.mimeType && ALLOWED_MIME_TYPES.has(options.mimeType) ? options.mimeType : "image/jpeg";
    return `data:${mime};base64,${buffer.toString("base64")}`;
  }

  configureCloudinary();

  return new Promise<string>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: options.folder,
        public_id: options.publicId,
        resource_type: "image",
        overwrite: true,
        transformation: [
          {
            width: 1600,
            crop: "limit",
            quality: "auto:good",
            fetch_format: "auto",
          },
        ],
      },
      (error, result) => {
        if (error || !result?.secure_url) {
          reject(error || new Error("Cloudinary upload failed"));
          return;
        }
        resolve(result.secure_url);
      }
    );
    stream.end(buffer);
  });
}

export async function uploadValidatedImage(
  file: File | null | undefined,
  options: { organizationId?: string; category: UploadCategory }
): Promise<string | null> {
  if (!file || !(file instanceof File) || file.size === 0) return null;

  const check = validateImageFile(file);
  if (!check.valid) {
    throw new Error(check.error);
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const orgSegment = options.organizationId ? options.organizationId.replace(/[^a-zA-Z0-9_-]/g, "") : "global";
  const folder = `hamro-bachat/${orgSegment}/${options.category}`;

  return uploadBufferToCloudinary(buffer, {
    folder,
    mimeType: check.mimeType,
  });
}

export async function uploadDataUriToCloudinary(
  dataUri: string,
  options: { organizationId?: string; category: UploadCategory }
): Promise<string> {
  if (!dataUri) return "";
  if (dataUri.startsWith("https://res.cloudinary.com/")) return dataUri;

  const match = dataUri.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i);
  if (!match) {
    throw new Error("Invalid image data URI. Only JPG, PNG, and WebP images are allowed.");
  }

  const mimeType = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.byteLength > MAX_FILE_SIZE_BYTES) {
    throw new Error("Image exceeds 5 MB limit.");
  }

  if (!isCloudinaryConfigured()) {
    return dataUri;
  }

  const orgSegment = options.organizationId ? options.organizationId.replace(/[^a-zA-Z0-9_-]/g, "") : "global";
  return uploadBufferToCloudinary(buffer, {
    folder: `hamro-bachat/${orgSegment}/${options.category}`,
    mimeType,
  });
}
