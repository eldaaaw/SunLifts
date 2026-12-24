import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteClient, updateClient } from "@/lib/clients";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

const body = z.object({
  name: z.string(), vatNumber: z.string().optional(), address: z.string().optional(),
  contactPerson: z.string().optional(), phone: z.string().optional(), email: z.string().optional(),
});

// PATCH /api/clients/:id  => تعديل بيانات العميل
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("clients.manage");
    const { id } = await params;
    await updateClient(id, body.parse(await req.json()));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
// DELETE /api/clients/:id  => حذف عميل بلا وثائق فقط (وإلا 409)
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("clients.manage");
    const { id } = await params;
    await deleteClient(id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
