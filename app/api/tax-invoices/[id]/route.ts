import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { checkPurchaseInput, deletePurchaseInvoice, updatePurchaseInvoice } from "@/lib/purchase-invoices";

export const runtime = "nodejs";

// PATCH /api/tax-invoices/:id  => تعديل الفاتورة (بالبيانات كاملة)
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("purchases.edit");
    const { id } = await params;
    const input = checkPurchaseInput(await req.json().catch(() => ({})));
    const invoice = await updatePurchaseInvoice(id, input, me.id);
    await audit(me, "purchase.update", id, `${invoice.invoiceNumber} · ${invoice.supplierName} · ${invoice.total}`);
    return NextResponse.json({ invoice });
  } catch (e) { return handleError(e); }
}

// DELETE /api/tax-invoices/:id
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("purchases.delete");
    const { id } = await params;
    const label = await deletePurchaseInvoice(id);
    await audit(me, "purchase.delete", id, label);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
