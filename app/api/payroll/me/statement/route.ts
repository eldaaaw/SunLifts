import { audit, requirePerm } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";
import { employeeIdForUser } from "@/lib/payroll";
import { statementFile } from "@/lib/payroll-export";

export const runtime = "nodejs";

// GET /api/payroll/me/statement?format=pdf|xlsx&from&to  => كشف حساب المستخدم نفسه («راتبي»)
export async function GET(req: Request) {
  try {
    const me = await requirePerm("payroll.self");
    const id = await employeeIdForUser(me.id);
    if (!id) throw new HttpError(404, "حسابك غير مربوط بسجل في الرواتب. راجع المحاسب.");
    const f = await statementFile(id, new URL(req.url).searchParams);
    await audit(me, "payroll.statement.self", id, f.format);
    return f.response;
  } catch (e) { return handleError(e); }
}
