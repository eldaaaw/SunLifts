import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { deleteTransaction } from "@/lib/external-transactions";

// DELETE /api/external-transactions/:id  حذف تعامل سُجّل خطأً
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("costs.view");
    const t = await deleteTransaction((await params).id);
    await audit(me, "external-transaction.delete", t.contractRootId, t.description.slice(0, 120));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
