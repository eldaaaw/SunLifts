import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { decidePending } from "@/lib/payroll";

export const runtime = "nodejs";

// POST /api/payroll/entries/:id/decision  body: { approve: boolean }  => اعتماد إضافي سجّله مشرف (يدخل الرصيد) أو رفضه (يُحذف)
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payroll.approve");
    const { id } = await params;
    const approve = (await req.json().catch(() => ({}))).approve !== false;
    const r = await decidePending(id, approve, { id: me.id, canApprove: true });
    await audit(me, approve ? "payroll.overtime.approve" : "payroll.overtime.reject", r.employeeId, r.label);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
