import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { movementSchema, MOVEMENT_LABEL } from "@/lib/dispatch-types";
import { handleError } from "@/lib/http";
import { addMovement, partMovements } from "@/lib/parts";

type Ctx = { params: Promise<{ id: string }> };
// GET /api/parts/:id/movements  آخر 100 حركة
export async function GET(_req: Request, { params }: Ctx) {
  try {
    await requirePerm("inventory.view");
    return NextResponse.json({ rows: await partMovements((await params).id) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return handleError(e); }
}
// POST /api/parts/:id/movements  { kind: receipt | adjustment, quantity, note }
export async function POST(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("inventory.manage");
    const { id } = await params, m = movementSchema.parse(await req.json().catch(() => ({})));
    await addMovement(id, m, me.id);
    await audit(me, `part.${m.kind}`, id, `${MOVEMENT_LABEL[m.kind]} ${m.quantity}${m.note ? ` · ${m.note}` : ""}`);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return handleError(e); }
}
