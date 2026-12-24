import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { settleRemaining } from "@/lib/balances";
import { handleError } from "@/lib/http";

const body = z.object({
  kind: z.enum(["contract", "quote"]),
  rootId: z.string().uuid("معرّف الوثيقة غير صالح"),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  method: z.string().max(50).optional(),
});

// POST /api/balances/settle  => تحصيل كل المتبقي على عقد أو عرض في السجل المالي (زر «تم السداد»)، في معاملة واحدة
export async function POST(req: Request) {
  try {
    const me = await requirePerm("payments.manage");
    const b = body.parse(await req.json());
    const r = await settleRemaining(b.kind, b.rootId, me.id, { paidAt: b.paidAt, method: b.method });
    await audit(me, "payments.settle", b.rootId, `kind=${b.kind} amount=${r.amount.toFixed(2)} claims=${r.invoices}`);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) { return handleError(e); }
}
