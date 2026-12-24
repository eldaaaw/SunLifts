import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { deleteElevator, updateElevator } from "@/lib/assets";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("clients.manage");
    const { id } = await params;
    await updateElevator(id, await req.json().catch(() => ({})));
    await audit(me, "elevator.update", id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
// DELETE: مصعد بلا بلاغات وغير مشمول بعقد
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("clients.manage");
    const name = await deleteElevator((await params).id);
    await audit(me, "elevator.delete", name);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
