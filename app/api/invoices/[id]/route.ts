import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { deleteInvoice, updateInvoice } from "@/lib/ledger";

// PATCH /api/invoices/:id  body: { amount, description?, dueDate? }  تصحيح مطالبة مسجلة (payments.edit)
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payments.edit");
    const r = await updateInvoice((await params).id, await req.json().catch(() => ({})));
    await audit(me, "invoice.edit", r.contractRootId ?? "", `#${r.number} قبل: ${r.before} ← بعد: ${r.after}`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// DELETE /api/invoices/:id  حذف فاتورة سُجّلت خطأً (بلا تحصيلات)
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payments.delete");
    const r = await deleteInvoice((await params).id);
    await audit(me, "invoice.delete", r.contractRootId ?? "", `#${r.number}`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
