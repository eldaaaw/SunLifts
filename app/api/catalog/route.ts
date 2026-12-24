import { NextResponse } from "next/server";
import { z } from "zod";
import { createCatalogItem, listCatalog, setSupplierQuotes } from "@/lib/catalog";
import { withTx } from "@/lib/db";
import { supplierQuotes } from "@/lib/schemas";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";
import { can, LIBRARY_ADD, LIBRARY_VIEW } from "@/lib/permissions";

// suppliers: عروض أسعار الموردين للبند (تُحفظ معه في المعاملة نفسها)
const body = z.object({ description: z.string(), unit: z.string().optional(), unitPrice: z.number({ invalid_type_error: "السعر مطلوب" }), unitCost: z.number().nullable().optional(), category: z.string().optional(),
  suppliers: supplierQuotes.optional() });

export async function GET(req: Request) {
  try {
    await requirePerm(...LIBRARY_VIEW);
    return NextResponse.json(await listCatalog()); } catch (e) { return handleError(e); }
}
// POST /api/catalog  => إضافة بند إلى مكتبة بنود عروض الأسعار (إضافة بنود للمكتبة أو إدارتها)
// سعر الشراء وأسعار الموردين تُقبل ممن يرى التكلفة فقط؛ غيره يضيف البند بسعر البيع وحده
export async function POST(req: Request) {
  try {
    const me = await requirePerm(...LIBRARY_ADD);
    const costs = can(me, "catalog.manage") || can(me, "costs.view");
    const { suppliers, ...b } = body.parse(await req.json());
    if (!costs) b.unitCost = null;
    const item = await withTx(async (c) => {
      const it = await createCatalogItem(b, c);
      if (suppliers && costs) await setSupplierQuotes(c, it.id, suppliers);
      return it;
    });
    return NextResponse.json(item, { status: 201 });
  } catch (e) { return handleError(e); }
}
