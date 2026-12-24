import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { accrueSalaries } from "@/lib/payroll";

export const runtime = "nodejs";

// POST /api/payroll/accrue  body: { month: "YYYY-MM" }  => إثبات رواتب الشهر لكل الموظفين الفعّالين (مرة واحدة لكل موظف)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("payroll.approve");
    const b = await req.json().catch(() => ({}));
    const r = await accrueSalaries(String(b.month ?? ""), me.id);
    if (r.created) await audit(me, "payroll.accrue", String(b.month), `${r.created} راتباً`);
    return NextResponse.json(r);
  } catch (e) { return handleError(e); }
}
