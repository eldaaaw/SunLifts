import { NextResponse } from "next/server";
import { addItemPhoto } from "@/lib/pm";
import { MAX_PM_PHOTO_BYTES } from "@/lib/pm-types";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs";

// POST /api/pm/visits/:id/photos  (multipart: itemId, file) => صورة واحدة لكل طلب (الواجهة تصغّرها قبل الرفع)
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("visits.manage");
    const { id } = await params;
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "لم يصل ملف");
    if (file.size > MAX_PM_PHOTO_BYTES) throw new HttpError(400, "حجم الصورة أكبر من 3 ميجابايت");
    const photoId = await addItemPhoto(id, String(form.get("itemId") ?? ""), file.type, Buffer.from(await file.arrayBuffer()), me.id);
    return NextResponse.json({ id: photoId });
  } catch (e) { return handleError(e); }
}
