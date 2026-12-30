import { NextResponse } from "next/server";
import { completeVisit } from "@/lib/pm";
import { MAX_SIGNATURE_BYTES } from "@/lib/pm-types";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs";

// POST /api/pm/visits/:id/complete  (multipart: data = JSON النتائج والموقّع، signature = PNG)
// النتائج والتوقيع في طلب واحد: ما وُقّع عليه هو ما حُفظ
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("visits.manage");
    const { id } = await params;
    const form = await req.formData();
    let data: unknown;
    try { data = JSON.parse(String(form.get("data") ?? "")); } catch { throw new HttpError(400, "بيانات غير صالحة"); }
    const file = form.get("signature");
    if (file instanceof File && file.size > MAX_SIGNATURE_BYTES) throw new HttpError(400, "صورة التوقيع أكبر من المسموح");
    const { failed } = await completeVisit(id, data, file instanceof File ? Buffer.from(await file.arrayBuffer()) : null, me);
    await audit(me, "pm.visit.complete", id, failed ? `${failed} بند به خلل` : "كل البنود سليمة");
    return NextResponse.json({ ok: true, failed });
  } catch (e) { return handleError(e); }
}
