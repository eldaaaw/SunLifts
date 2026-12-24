import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { createDisclaimer, DEFECTS_MAX } from "@/lib/disclaimer";

const body = z.object({
  elevatorIds: z.array(z.string()).min(1, "اختر مصعداً واحداً على الأقل").max(100),
  defects: z.string().trim().min(3, "اكتب الأعطال التي وُجدت").max(DEFECTS_MAX, `وصف الأعطال ${DEFECTS_MAX} حرف كحد أقصى`),
});

// POST /api/contracts/:rootId/disclaimers  { elevatorIds, defects }  => يحفظ الخطاب في أرشيف العقد ويعيد رابط PDF
// لمن يعدّل العقود أو يدير الزيارات (الفني في الموقع). يُسجَّل في سجل العمليات.
export async function POST(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("contracts.edit", "visits.manage");
    const { rootId } = await params;
    const parsed = body.safeParse(await req.json().catch(() => ({})));
    // رسالة الحقل نفسه بدل «بيانات غير صالحة»
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" }, { status: 400 });
    const id = await createDisclaimer(rootId, parsed.data.elevatorIds, parsed.data.defects, me.id);
    await audit(me, "contract.disclaimer", rootId, `${id}: ${parsed.data.defects}`.slice(0, 400));
    return NextResponse.json({ id, pdfUrl: `/api/disclaimers/${id}/pdf?mode=full` }, { status: 201 });
  } catch (e) { return handleError(e); }
}
