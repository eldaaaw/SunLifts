import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { partSchema } from "@/lib/dispatch-types";
import { handleError } from "@/lib/http";
import { updatePart } from "@/lib/parts";
import { can } from "@/lib/permissions";

// PATCH /api/parts/:id  بيانات القطعة كاملة، ومنها إيقافها (active: false)
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("inventory.manage");
    const p = partSchema.parse(await req.json().catch(() => ({})));
    if (!can(me, "costs.view")) delete p.unitCost;
    await updatePart((await params).id, p);
    await audit(me, "part.update", p.code, p.active ? p.name : `${p.name} (موقوفة)`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
