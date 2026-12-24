import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { setMonthLock } from "@/lib/payroll";

export const runtime = "nodejs";

// POST /api/payroll/months  body: { month: "YYYY-MM", locked: boolean }  => إقفال شهر الرواتب بعد الصرف (أو فتحه)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("payroll.approve");
    const b = await req.json().catch(() => ({}));
    const month = String(b.month ?? ""), locked = b.locked !== false;
    await setMonthLock(month, locked, me.id);
    await audit(me, locked ? "payroll.month.lock" : "payroll.month.unlock", month);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
