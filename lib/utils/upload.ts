import { uploadValidatedImage, type UploadCategory } from "@/lib/services/storage";

export async function uploadFile(
  file: File | null,
  options?: { organizationId?: string; category?: UploadCategory }
): Promise<string | null> {
  return uploadValidatedImage(file, {
    organizationId: options?.organizationId,
    category: options?.category || "profiles",
  });
}
