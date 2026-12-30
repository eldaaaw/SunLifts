import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { agingCsv } from "@/lib/aging";
import { isBucket } from "@/lib/aging-types";
import { contentDisposition, documentFileName } from "@/lib/file-name";
import { todayRiyadh } from "@/lib/dates";

export const runtime = "nodejs";

// GET /api/finance/aging?bucket&q  => أعمار الذمم CSV بالمرشحات نفسها التي في الصفحة
export async function GET(req: Request) {
  try {
    const me = await requirePerm("payments.manage");
    const sp = new URL(req.url).searchParams, b = sp.get("bucket"), day = todayRiyadh();
    const csv = await agingCsv({ bucket: isBucket(b) ? b : undefined, q: sp.get("q") ?? undefined });
    await audit(me, "finance.aging.export", undefined, isBucket(b) ? b : undefined);
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": contentDisposition("attachment", documentFileName(["أعمار الذمم", day], "", "csv"), `aging-${day}.csv`), "Cache-Control": "private, no-store" } });
  } catch (e) { return handleError(e); }
}
