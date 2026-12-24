import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { deleteAdjustment } from "@/lib/agents";

// DELETE /api/commissions/adjustments/:id  حذف تسوية سُجّلت خطأً
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("agents.manage");
    const rootId = await deleteAdjustment((await params).id);
    await audit(me, "commission.adjust-delete", rootId);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
