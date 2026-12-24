import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, confirmOwnPassword, requirePerm } from "@/lib/auth";
import { checkDeleteReason, purgeQuote } from "@/lib/contract-admin";
import { handleError } from "@/lib/http";

const body = z.object({ reason: z.string().max(4000), password: z.string().min(1, "أدخل كلمة المرور").max(200) });

// DELETE /api/quotes/:rootId  body: { reason, password }  => حذف عرض السعر وكل مراجعاته نهائياً (quotes.delete)
// السبب إلزامي، وكلمة مرور المستخدم نفسه تُتحقق هنا مع الحذف (قفل المحاولات وسجل العمليات من confirmOwnPassword)
export async function DELETE(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("quotes.delete");
    const { rootId } = await params;
    const b = body.parse(await req.json().catch(() => ({})));
    const reason = checkDeleteReason(b.reason);
    await confirmOwnPassword(me, b.password, "quote.delete");
    const { serial } = await purgeQuote(rootId, reason, me.username);
    await audit(me, "quote.delete", serial ?? rootId, reason.slice(0, 400));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
