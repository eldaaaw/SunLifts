import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { accountStatementFile } from "@/lib/accounts-export";

export const runtime = "nodejs";

// GET /api/accounts/:id/statement?format=pdf|xlsx&from&to  => كشف حساب الشخص
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("accounts.export");
    const { id } = await params;
    const f = await accountStatementFile(id, new URL(req.url).searchParams);
    await audit(me, "account.statement", id, `${f.name} · ${f.format}`);
    return f.response;
  } catch (e) { return handleError(e); }
}
