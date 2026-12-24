import { NextResponse } from "next/server";
import { renderReportPdf } from "@/lib/pdf";
import { isReportKind } from "@/lib/reports";
import { canonicalQuery } from "@/lib/list-filters";
import { allowedSections } from "@/lib/report-options";
import { todayRiyadh } from "@/lib/dates";
import { requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs"; // Puppeteer لا يعمل على Edge

const KEYS = ["q", "state", "from", "to", "pay", "cstate", "qstatus", "qpay", "year", "sec", "col", "agent", "fpay", "fstate", "fqs", "fqpay"];   // مرشحات القوائم فقط، وما عداها يُتجاهل

// GET /api/reports/:kind?...  kind = contracts | quotes | agents | overview  (بنفس مرشحات القائمة التي فُتح منها)
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  try {
    const { kind } = await params;
    if (!isReportKind(kind)) throw new HttpError(404, "نوع التقرير غير معروف");
    const me = await requirePerm("reports.view");
    await requirePerm(({ contracts: "contracts.view", quotes: "quotes.view", agents: "agents.view", overview: "dashboard.view" } as const)[kind]);
    const sp = new URL(req.url).searchParams;
    const picked: Record<string, string> = {};
    for (const k of KEYS) { const v = sp.get(k); if (v) picked[k] = v.slice(0, 120); }
    if (!can(me, "agents.view")) {            // المندوب ومرشحه لمن يملك صلاحية المناديب فقط
      delete picked.agent;
      if (picked.col) picked.col = picked.col.split(",").filter((c) => c !== "agent").join(",") || "none";
    }
    // الأقسام بصلاحيات ملخص الأعمال: يُحذف غير المسموح بصمت قبل التوقيع، فلا تعرضه صفحة الطباعة مهما طُلب.
    // غياب sec كان يعني «كل الأقسام»، فيصير «كل المسموح»
    const allowed = allowedSections(kind, (p) => can(me, p));
    const sec = picked.sec === undefined ? allowed : picked.sec.split(",").map((x) => x.trim()).filter((x) => allowed.includes(x));
    if (sec.length === 0) throw new HttpError(403, allowed.length ? "اختر قسماً واحداً على الأقل مما يحق لك عرضه" : "لا تملك صلاحية عرض أي قسم من هذا التقرير");
    picked.sec = sec.join(",");
    const pdf = await renderReportPdf(kind, canonicalQuery(picked));
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="report-${kind}-${todayRiyadh()}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) { return handleError(e); }
}
