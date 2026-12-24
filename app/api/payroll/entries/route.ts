import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";
import { addEntry, checkEntryInput } from "@/lib/payroll";
import { fmtHours } from "@/lib/payroll-types";

export const runtime = "nodejs";

// POST /api/payroll/entries  body: { employeeId, kind, date, amount?, hours?, ratePercent?, manual?, supportId?, method?, note?, period? }
export async function POST(req: Request) {
  try {
    const me = await requirePerm("payroll.create", "payroll.approve");
    const input = checkEntryInput(await req.json().catch(() => ({})));
    // الصرف وإثبات الراتب اعتماد مالي؛ الإضافي والبدل والمكافأة والخصم إنشاء
    const need = input.kind === "payment" || input.kind === "salary" ? "payroll.approve" : "payroll.create";
    if (!can(me, need)) throw new HttpError(403, need === "payroll.approve" ? "الصرف وإثبات الراتب يحتاجان صلاحية اعتماد الرواتب" : "ليست لديك صلاحية تسجيل حركات الرواتب");
    const entry = await addEntry(input, { id: me.id, canApprove: can(me, "payroll.approve") });
    await audit(me, `payroll.${entry.kind}`, entry.employeeId, `${entry.amount} · ${entry.date}${entry.hours ? ` · ${fmtHours(entry.hours)} ساعة` : ""}`);
    return NextResponse.json({ entry }, { status: 201 });
  } catch (e) { return handleError(e); }
}
