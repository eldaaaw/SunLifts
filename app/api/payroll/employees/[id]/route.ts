import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { checkEmployeeInput, deleteEmployee, updateEmployee } from "@/lib/payroll";

export const runtime = "nodejs";

// PATCH /api/payroll/employees/:id  => تعديل بيانات الموظف وراتبه (أو إيقافه/تفعيله بـ active)
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payroll.edit");
    const { id } = await params;
    const e = await updateEmployee(id, checkEmployeeInput(await req.json().catch(() => ({}))));
    await audit(me, "payroll.employee.update", id, `${e.name} · ${e.baseSalary}${e.active ? "" : " · موقوف"}`);
    return NextResponse.json({ employee: e });
  } catch (e) { return handleError(e); }
}

// DELETE /api/payroll/employees/:id  => حذف موظف بلا حركات
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payroll.delete");
    const { id } = await params;
    const name = await deleteEmployee(id);
    await audit(me, "payroll.employee.delete", id, name);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
