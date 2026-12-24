import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { handleError } from "@/lib/http";
import { addTeamOvertime } from "@/lib/payroll";
import { fmtHours } from "@/lib/payroll-types";

export const runtime = "nodejs";

// POST /api/payroll/team-overtime  body: { employeeId, date, hours: "2:30", note? }
// المشرف يسجّل إضافياً لموظف في فريقه؛ الرد بلا مبالغ (تُحسب في الخادم وتظهر لمن يملك صلاحية الرواتب فقط)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("payroll.overtime");
    const r = await addTeamOvertime(await req.json().catch(() => ({})), { id: me.id, canApprove: can(me, "payroll.approve"), name: me.displayName || me.username });
    await audit(me, "payroll.overtime.team", r.id, `${r.employeeName} · ${fmtHours(r.hours)} ساعة`);
    return NextResponse.json({ ok: true, status: r.status }, { status: 201 });
  } catch (e) { return handleError(e); }
}
