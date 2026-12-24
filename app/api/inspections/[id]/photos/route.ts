import { NextResponse } from "next/server";
import { addPhoto, MAX_PHOTO_BYTES } from "@/lib/inspections";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs";

// POST /api/inspections/:id/photos  (multipart: file) => صورة واحدة لكل طلب (الواجهة تصغّرها قبل الرفع)
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("inspections.edit");
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "المعاينة غير موجودة");
    const file = (await req.formData()).get("file");
    if (!(file instanceof File)) throw new HttpError(400, "لم يصل ملف");
    if (file.size > MAX_PHOTO_BYTES) throw new HttpError(400, "حجم الصورة أكبر من 3 ميجابايت");
    const photoId = await addPhoto(id, file.type, Buffer.from(await file.arrayBuffer()));
    return NextResponse.json({ id: photoId });
  } catch (e) { return handleError(e); }
}
