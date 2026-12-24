import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { handleError } from "@/lib/http";
import { recordPayment } from "@/lib/ledger";

const body = z.object({ invoiceId: z.string().min(1, "اختر الفاتورة"), amount: z.number({ invalid_type_error: "المبلغ مطلوب" }), method: z.string().max(100).optional(), reference: z.string().max(200).optional(), paidAt: z.string().max(10).optional(), collectorPartyId: z.string().max(36).optional().nullable() });

// POST /api/payments  تحصيل على فاتورة (لا يتجاوز المتبقي منها) — لمن يدير السداد
export async function POST(req: Request) {
  try {
    const me = await requirePerm("payments.manage");
    const b = body.parse(await req.json());
    // «استلمها شخص»: حركة على حسابه الجاري، فتحتاج صلاحية تسجيل حركات الحسابات
    if (b.collectorPartyId && !can(me, "accounts.create")) throw new HttpError(403, "تحديد من استلم المبلغ يحتاج صلاحية الحسابات الجارية");
    await recordPayment(b, me.id);
    await audit(me, "payment.create", b.invoiceId, String(b.amount));
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return handleError(e); }
}
