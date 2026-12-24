import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { collectionsFile } from "@/lib/accounts-export";

export const runtime = "nodejs";

// GET /api/accounts/collections?from&to&method&collector  => التحصيلات (Excel)
export async function GET(req: Request) {
  try {
    const me = await requirePerm("accounts.export");
    const sp = new URL(req.url).searchParams;
    const res = await collectionsFile({ from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined, method: sp.get("method") ?? undefined, collector: sp.get("collector") ?? undefined });
    await audit(me, "account.collections.export", "", sp.toString());
    return res;
  } catch (e) { return handleError(e); }
}
