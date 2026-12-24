import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { handleError } from "@/lib/http";
import { deleteEntry, updateEntry } from "@/lib/payroll";

export const runtime = "nodejs";

// PATCH /api/payroll/entries/:id  body: { date, amount?, hours? ("2:30"), ratePercent?, manual?, method?, note?, period? }
// تعديل حركة (خطأ في التاريخ أو المبلغ أو الوقت) بدل حذفها وإعادتها. سجل العمليات يحفظ القيمة قبل وبعد.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payroll.edit");
    const { id } = await params;
    const r = await updateEntry(id, await req.json().catch(() => ({})), { id: me.id, canApprove: can(me, "payroll.approve") });
    await audit(me, "payroll.entry.edit", r.employeeId, `قبل: ${r.before} ← بعد: ${r.after}`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// DELETE /api/payroll/entries/:id  => حذف حركة (خطأ إدخال)
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payroll.delete");
    const { id } = await params;
    const r = await deleteEntry(id, { id: me.id, canApprove: can(me, "payroll.approve") });
    await audit(me, "payroll.entry.delete", r.employeeId, r.label);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
