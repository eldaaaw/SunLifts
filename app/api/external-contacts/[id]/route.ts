import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { checkExternalInput, deleteExternal, updateExternal } from "@/lib/external-contacts";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("users.manage");
    const input = checkExternalInput(await req.json().catch(() => ({})));
    await updateExternal((await params).id, input);
    await audit(me, "external.update", input.name);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("users.manage");
    const name = await deleteExternal((await params).id);
    await audit(me, "external.delete", name);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
