import { NextResponse } from "next/server";
import { deleteItemPhoto, getAttachment } from "@/lib/pm";
import { requirePerm } from "@/lib/auth";
import { isInternal } from "@/lib/session-cookie";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

// GET => صورة بند أو توقيع العميل: لمن يعرض الزيارات، أو لـ Puppeteer (المفتاح الداخلي) عند بناء التقرير
export async function GET(req: Request, { params }: Ctx) {
  try {
    if (!(await isInternal(req.headers.get("x-internal-key")))) await requirePerm("visits.view");
    const f = await getAttachment((await params).id);
    if (!f) throw new HttpError(404, "الملف غير موجود");
    return new NextResponse(new Uint8Array(f.data), { headers: { "Content-Type": f.mime, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
  } catch (e) { return handleError(e); }
}

// DELETE => حذف صورة بند ما دامت الزيارة جارية
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    await requirePerm("visits.manage");
    await deleteItemPhoto((await params).id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
