import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteUnit, renameUnit } from "@/lib/units";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("catalog.manage");
    const { id } = await params;
    const b = z.object({ name: z.string() }).parse(await req.json());
    return NextResponse.json(await renameUnit(id, b.name));
  } catch (e) { return handleError(e); }
}
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("catalog.manage");
    const { id } = await params;
    await deleteUnit(id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
