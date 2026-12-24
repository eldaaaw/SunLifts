import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { can } from "@/lib/permissions";
import { deletePartyEntry, updatePartyEntry } from "@/lib/accounts";

// PATCH /api/accounts/entries/:id  => تصحيح حركة (المبلغ والتاريخ والملاحظة…)؛ سجل العمليات يحفظ قبل/بعد
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.edit");
    const r = await updatePartyEntry((await params).id, await req.json().catch(() => ({})), me.id);
    await audit(me, "account.entry.edit", r.partyId, `قبل: ${r.before} ← بعد: ${r.after}`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// DELETE /api/accounts/entries/:id  => حذف حركة (تحويل المطالبة يُلغى، وخصم الراتب يُحذف من الرواتب)
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.delete");
    const r = await deletePartyEntry((await params).id, { id: me.id, canApprove: can(me, "payroll.approve") });
    await audit(me, "account.entry.delete", r.partyId, r.label);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
