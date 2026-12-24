import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { deleteRole, updateRole } from "@/lib/admin";
import { handleError } from "@/lib/http";

const body = z.object({ name: z.string().max(50), permissions: z.array(z.string()).max(50) });

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("users.manage");
    const { id } = await params;
    const b = body.parse(await req.json());
    await updateRole(id, b.name, b.permissions, me);
    await audit(me, "role.update", b.name, b.permissions.join(","));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("users.manage");
    const { id } = await params;
    await deleteRole(id, me);
    await audit(me, "role.delete", id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
