import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteCatalogItem, setSupplierQuotes, updateCatalogItem } from "@/lib/catalog";
import { withTx } from "@/lib/db";
import { supplierQuotes } from "@/lib/schemas";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

const body = z.object({ description: z.string().optional(), unit: z.string().optional(), unitPrice: z.number().optional(), unitCost: z.number().nullable().optional(), category: z.string().optional(),
  suppliers: supplierQuotes.optional() });

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("catalog.manage");
    const { id } = await params;
    const { suppliers, ...b } = body.parse(await req.json());
    return NextResponse.json(await withTx(async (c) => {
      const it = await updateCatalogItem(id, b, c);
      if (suppliers) await setSupplierQuotes(c, id, suppliers);
      return it;
    }));
  } catch (e) { return handleError(e); }
}
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("catalog.manage");
    const { id } = await params;
    await deleteCatalogItem(id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
