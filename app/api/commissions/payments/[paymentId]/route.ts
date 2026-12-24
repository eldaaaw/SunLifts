import { NextResponse } from "next/server";
import { deletePayment } from "@/lib/agents";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

// DELETE /api/commissions/payments/:paymentId  => حذف دفعة مسجّلة بالخطأ
export async function DELETE(req: Request, { params }: { params: Promise<{ paymentId: string }> }) {
  try {
    await requirePerm("agents.manage");
    const { paymentId } = await params;
    await deletePayment(paymentId);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
