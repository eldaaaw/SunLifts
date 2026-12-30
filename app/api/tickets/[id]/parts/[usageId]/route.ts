import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { usageActionSchema } from "@/lib/dispatch-types";
import { handleError } from "@/lib/http";
import { settleUsage } from "@/lib/parts";

// PATCH /api/tickets/:id/parts/:usageId  { action: consume | release | return }
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string; usageId: string }> }) {
  try {
    const me = await requirePerm("tickets.view");
    const { action } = usageActionSchema.parse(await req.json().catch(() => ({}))), { id, usageId } = await params;
    const r = await settleUsage(id, usageId, action, me.id);
    if (r.changed) await audit(me, `ticket.part.${action}`, `#${r.number}`, usageId);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
