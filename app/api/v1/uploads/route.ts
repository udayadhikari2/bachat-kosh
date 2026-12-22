import { NextRequest, NextResponse } from "next/server";
import { requireSession, apiErrorResponse } from "@/lib/auth/guards";
import { uploadValidatedImage, type UploadCategory } from "@/lib/services/storage";

export async function POST(req: NextRequest) {
  try {
    const actor = await requireSession({ verifyActive: true });
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const rawCategory = String(formData.get("category") || "proofs");
    const category: UploadCategory =
      rawCategory === "profiles" ||
      rawCategory === "documents" ||
      rawCategory === "qr" ||
      rawCategory === "proofs"
        ? rawCategory
        : "proofs";

    if (!file) {
      return NextResponse.json({ success: false, error: "File is required." }, { status: 400 });
    }

    const url = await uploadValidatedImage(file, {
      organizationId: actor.organizationId,
      category,
    });

    if (!url) {
      return NextResponse.json({ success: false, error: "Upload failed." }, { status: 400 });
    }

    return NextResponse.json({ success: true, url });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
