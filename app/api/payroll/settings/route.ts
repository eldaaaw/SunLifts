import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { savePayrollSettings } from "@/lib/payroll";

export const runtime = "nodejs";

// PUT /api/payroll/settings  body: { cdShiftAllowance, overtimeRate }
export async function PUT(req: Request) {
  try {
    const me = await requirePerm("payroll.edit");
    const s = await savePayrollSettings(await req.json().catch(() => ({})));
    await audit(me, "payroll.settings", "payroll", `بدل المناوبة ${s.cdShiftAllowance} · الإضافي ${s.overtimeRate}%`);
    return NextResponse.json({ settings: s });
  } catch (e) { return handleError(e); }
}
