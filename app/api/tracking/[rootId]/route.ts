import { NextResponse } from "next/server";
import { z } from "zod";
import { setTracking } from "@/lib/tracking";
import { audit, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";

const date = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "تاريخ غير صالح");
const body = z.object({
  paymentNote: z.string().trim().max(500).optional(),
  state: z.enum(["active", "pending", "cancelled"]).optional(),
  remindOn: date.optional(),                       // تاريخ تذكير السداد ("" = بلا تاريخ)
  cdFiledAt: date.optional(),                      // رفع المعاملة في الدفاع المدني ("" = إلغاء الرفع)
  cdRef: z.string().trim().max(100).optional(),
  cdNote: z.string().trim().max(500).optional(),
  cdAckAt: date.optional(),                        // تأكيد التذكير الدوري
  installmentsTotal: z.number().int().min(0).max(120).optional(),   // خطة الدفعات (0 = بلا خطة)؛ المغطّى منها يُحسب من المسدَّد
  periodicVisits: z.boolean().optional(),          // false = عقد معاملة فقط: لا زيارات دورية (contracts.edit)
});

// PUT /api/tracking/:rootId  => حالة العقد (إلغاء/تفعيل: contracts.cancel) وملاحظة السداد وخطة الدفعات والتذكير والدفاع المدني (payments.manage).
// حالة السداد لا تُكتب: محسوبة من السجل المالي (ترحيل 058)، فيُرفض إرسالها صراحةً بدل تجاهلها بصمت.
export async function PUT(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("payments.manage", "contracts.cancel", "contracts.edit");
    const { rootId } = await params;
    const raw = await req.json();
    if (raw && typeof raw === "object" && ("paymentStatus" in raw || "installmentsPaid" in raw))
      throw new HttpError(400, "حالة السداد تُحسب من المطالبات والتحصيلات: سجّل التحصيل في السجل المالي بدل تغيير الحالة");
    const b = body.parse(raw);
    const { state, periodicVisits, ...rest } = b;
    if (state !== undefined && !can(me, "contracts.cancel")) throw new HttpError(403, "ليست لديك صلاحية تغيير حالة العقد");
    if (periodicVisits !== undefined && !can(me, "contracts.edit")) throw new HttpError(403, "ليست لديك صلاحية تعديل إعدادات العقد");
    if (Object.values(rest).some((v) => v !== undefined) && !can(me, "payments.manage")) throw new HttpError(403, "ليست لديك صلاحية تعديل السداد");
    await setTracking(rootId, b);
    if (state !== undefined) await audit(me, `contract.state.${state}`, rootId);
    if (periodicVisits !== undefined) await audit(me, periodicVisits ? "contract.visits.on" : "contract.visits.off", rootId);
    if (b.cdFiledAt !== undefined) await audit(me, b.cdFiledAt ? "civil-defense.file" : "civil-defense.unfile", rootId, b.cdRef);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
