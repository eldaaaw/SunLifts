import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { checkEmployeeInput, createEmployee } from "@/lib/payroll";

export const runtime = "nodejs";

// POST /api/payroll/employees  => موظف جديد في الرواتب
export async function POST(req: Request) {
  try {
    const me = await requirePerm("payroll.create");
    const e = await createEmployee(checkEmployeeInput(await req.json().catch(() => ({}))), me.id);
    await audit(me, "payroll.employee.create", e.id, e.name);
    return NextResponse.json({ employee: e }, { status: 201 });
  } catch (e) { return handleError(e); }
}
