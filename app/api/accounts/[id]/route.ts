import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { deleteParty, updateParty } from "@/lib/accounts";

// PATCH /api/accounts/:id  => تعديل بيانات الشخص (أو إيقافه active:false)
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.edit");
    const { id } = await params;
    const name = await updateParty(id, await req.json().catch(() => ({})));
    await audit(me, "account.party.edit", id, name);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// DELETE /api/accounts/:id  => حذف شخص بلا حركات
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.delete");
    const { id } = await params;
    const name = await deleteParty(id);
    await audit(me, "account.party.delete", id, name);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
