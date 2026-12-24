import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { deleteTeamOvertime, updateTeamOvertime } from "@/lib/payroll";

export const runtime = "nodejs";

// PATCH /api/payroll/team-overtime/:id  => تعديل إضافي سجّله المشرف نفسه ما دام لم يُعتمد
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payroll.overtime");
    const r = await updateTeamOvertime((await params).id, await req.json().catch(() => ({})), { id: me.id, canApprove: false });
    await audit(me, "payroll.overtime.team.edit", r.employeeId, `قبل: ${r.before} ← بعد: ${r.after}`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// DELETE /api/payroll/team-overtime/:id  => حذف إضافي سجّله المشرف نفسه ما دام لم يُعتمد
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payroll.overtime");
    const r = await deleteTeamOvertime((await params).id, { id: me.id, canApprove: false });
    await audit(me, "payroll.overtime.team.delete", r.employeeId, r.label);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
