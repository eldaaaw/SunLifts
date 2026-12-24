import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { createInvoice } from "@/lib/ledger";

const body = z.object({
  claimType: z.enum(["contract", "quote"]), referenceId: z.string(),
  amount: z.number({ invalid_type_error: "مبلغ المطالبة مطلوب" }), description: z.string().max(2000).optional(),
  dueDate: z.string().min(1, "حدد آخر موعد للسداد").max(10),
});

// POST /api/invoices  { claimType, referenceId, amount, dueDate }  مطالبة مالية على عقد أو عرض سعر — لمن يدير السداد.
// يعيد رابط خطاب المطالبة (PDF)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("payments.manage");
    const parsed = body.safeParse(await req.json().catch(() => ({})));
    // رسالة الحقل نفسه بدل «بيانات غير صالحة»
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" }, { status: 400 });
    const b = parsed.data;
    const { id, number } = await createInvoice(b, me.id);
    await audit(me, "invoice.create", b.referenceId, `#${number} · ${b.claimType} · ${b.amount}`);
    return NextResponse.json({ id, number, pdfUrl: `/api/invoices/${id}/pdf?mode=full` }, { status: 201 });
  } catch (e) { return handleError(e); }
}
