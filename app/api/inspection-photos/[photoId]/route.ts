import { NextResponse } from "next/server";
import { z } from "zod";
import { deletePhoto, getPhoto, setPhotoCaption } from "@/lib/inspections";
import { currentUser, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { isInternal } from "@/lib/session-cookie";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs";

// GET => الصورة نفسها. تُفتح لمن يملك عرض المعاينات، أو لـ Puppeteer (المفتاح الداخلي) عند بناء ملف PDF
export async function GET(req: Request, { params }: { params: Promise<{ photoId: string }> }) {
  try {
    if (!(await isInternal(req.headers.get("x-internal-key")))) {
      const me = await currentUser();
      if (!me) throw new HttpError(401, "انتهت الجلسة. سجّل الدخول من جديد.");
      if (!can(me, "inspections.view")) throw new HttpError(403, "ليست لديك صلاحية لهذا الإجراء");
    }
    const p = await getPhoto((await params).photoId);
    if (!p) throw new HttpError(404, "الصورة غير موجودة");
    return new NextResponse(new Uint8Array(p.data), { headers: { "Content-Type": p.mime, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch (e) { return handleError(e); }
}

// DELETE => حذف صورة
export async function DELETE(_req: Request, { params }: { params: Promise<{ photoId: string }> }) {
  try {
    await requirePerm("inspections.edit");
    await deletePhoto((await params).photoId);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// PATCH => تعليق الصورة (مثل «غرفة الماكينة»)
export async function PATCH(req: Request, { params }: { params: Promise<{ photoId: string }> }) {
  try {
    await requirePerm("inspections.edit");
    const { caption } = z.object({ caption: z.string().max(120) }).parse(await req.json());
    await setPhotoCaption((await params).photoId, caption);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
