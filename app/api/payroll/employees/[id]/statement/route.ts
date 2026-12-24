import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { statementFile } from "@/lib/payroll-export";

export const runtime = "nodejs";

// GET /api/payroll/employees/:id/statement?format=xlsx|pdf&from&to  => كشف حساب الموظف
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("payroll.export");
    const { id } = await params;
    const f = await statementFile(id, new URL(req.url).searchParams);
    await audit(me, "payroll.statement", id, `${f.name} · ${f.format}`);
    return f.response;
  } catch (e) { return handleError(e); }
}
