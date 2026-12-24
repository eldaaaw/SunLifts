import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { checkPurchaseInput, createPurchaseInvoice, listPurchaseInvoices, parseFilter } from "@/lib/purchase-invoices";

export const runtime = "nodejs";

// GET /api/tax-invoices?from&to&q  => الفواتير الضريبية (المشتريات) ومجاميعها
export async function GET(req: Request) {
  try {
    await requirePerm("purchases.view");
    return NextResponse.json(await listPurchaseInvoices(parseFilter(new URL(req.url).searchParams)));
  } catch (e) { return handleError(e); }
}

// POST /api/tax-invoices  body: { invoiceNumber, invoiceDate, subtotal, supplierName, supplierVat, notes }
export async function POST(req: Request) {
  try {
    const me = await requirePerm("purchases.create");
    const input = checkPurchaseInput(await req.json().catch(() => ({})));
    const invoice = await createPurchaseInvoice(input, me.id);
    await audit(me, "purchase.create", invoice.id, `${invoice.invoiceNumber} · ${invoice.supplierName} · ${invoice.total}`);
    return NextResponse.json({ invoice }, { status: 201 });
  } catch (e) { return handleError(e); }
}
