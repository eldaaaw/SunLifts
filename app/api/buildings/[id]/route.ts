import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { deleteBuilding, updateBuilding } from "@/lib/assets";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("clients.manage");
    const { id } = await params;
    await updateBuilding(id, await req.json().catch(() => ({})));
    await audit(me, "building.update", id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
// DELETE: مبنى بلا مصاعد فقط
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("clients.manage");
    const name = await deleteBuilding((await params).id);
    await audit(me, "building.delete", name);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
