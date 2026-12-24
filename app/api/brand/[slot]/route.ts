import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { isInternal } from "@/lib/session-cookie";
import { readBrandAsset } from "@/lib/brand-assets";
import { optionalTenantId, withTenant } from "@/lib/db";
import { activeTenantBySlug, soleTenantId } from "@/lib/tenants";
import { isBrandSlot, SLOT } from "@/lib/brand-slots";

export const runtime = "nodejs";

// GET /api/brand/:slot[?v=<بصمة>]  ملف هوية المنشأة.
// الشعاران والأيقونة للجميع (صفحة الدخول وتبويب المتصفح ولوحة التلفاز)؛ الورق الرسمي والتوقيعان والختم لمن سجّل الدخول
// أو لمولّد PDF (المفتاح الداخلي). الاستجابة صورة فقط: nosniff وسياسة محتوى تمنع أي تنفيذ إن فُتحت مباشرة.
export async function GET(req: Request, { params }: { params: Promise<{ slot: string }> }) {
  try {
    const { slot } = await params;
    if (!isBrandSlot(slot)) throw new HttpError(404, "غير موجود");
    if (!SLOT[slot].public && !(await isInternal(req.headers.get("x-internal-key"))) && !(await currentUser()))
      throw new HttpError(401, "انتهت الجلسة. سجّل الدخول من جديد.");
    // المستأجر: الطلب (جلسة أو مولّد PDF؛ الموقوفة 403)، وللخانات العامة فقط رمز منشأة نشطة في الرابط (t=) أو المنشأة الوحيدة النشطة
    const tenantId = (await optionalTenantId())
      ?? (SLOT[slot].public ? ((await activeTenantBySlug(new URL(req.url).searchParams.get("t"))) ?? (await soleTenantId())) : null);
    if (!tenantId) throw new HttpError(404, "لا يوجد ملف لهذه الخانة");
    const f = await withTenant(tenantId, () => readBrandAsset(slot));
    if (!f) throw new HttpError(404, "لا يوجد ملف لهذه الخانة");
    const v = new URL(req.url).searchParams.get("v");
    const cache = v && f.sha256.startsWith(v) ? "max-age=31536000, immutable" : "no-cache";
    return new NextResponse(new Uint8Array(f.data), {
      headers: {
        "Content-Type": f.mime,
        "Content-Length": String(f.size),
        "Cache-Control": `${SLOT[slot].public ? "public" : "private"}, ${cache}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        ETag: `"${f.sha256}"`,
      },
    });
  } catch (e) { return handleError(e); }
}
