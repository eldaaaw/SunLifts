import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { canonicalQuery } from "@/lib/list-filters";
import { todayRiyadh } from "@/lib/dates";
import { exportRows, filterLabel, parseFilter } from "@/lib/purchase-invoices";
import { writeCsv, writeXlsx } from "@/lib/xlsx";
import { invoicesPhrase } from "@/lib/purchase-types";
import { renderTaxInvoicesPdf } from "@/lib/pdf";

export const runtime = "nodejs"; // Puppeteer وzlib

// GET /api/tax-invoices/export?format=xlsx|csv|pdf&from&to&q  => تقرير الفواتير الضريبية بالمرشحات نفسها
export async function GET(req: Request) {
  try {
    const me = await requirePerm("purchases.export");
    const sp = new URL(req.url).searchParams;
    const format = sp.get("format") ?? "xlsx";
    if (!["xlsx", "csv", "pdf"].includes(format)) throw new HttpError(400, "صيغة التصدير غير معروفة");
    const f = parseFilter(sp);
    const base = `tax-invoices-${f.from ?? ""}${f.to ? `_${f.to}` : ""}`.replace(/-$/, "") || "tax-invoices";
    const name = (ext: string) => `attachment; filename="${base}-${todayRiyadh()}.${ext}"`;
    await audit(me, "purchase.export", format, filterLabel(f) || "كل الفواتير");

    if (format === "pdf") {
      const pdf = await renderTaxInvoicesPdf(canonicalQuery({ from: f.from, to: f.to, q: f.q }));
      return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": name("pdf"), "Cache-Control": "private, no-store" } });
    }
    const { header, rows, totals } = await exportRows(f);
    const totalRow = ["المجموع", invoicesPhrase(totals.count), "", "", totals.subtotal, totals.vat, totals.total, ""];
    if (format === "csv") {
      return new NextResponse(writeCsv([header, ...rows]), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": name("csv"), "Cache-Control": "private, no-store" } });
    }
    const xlsx = writeXlsx([{
      name: "الفواتير الضريبية",
      rows: [header, ...rows, [], totalRow],
      widths: [14, 16, 34, 20, 18, 14, 16, 30],
      boldRows: [rows.length + 2],
    }]);
    return new NextResponse(new Uint8Array(xlsx), {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": name("xlsx"), "Cache-Control": "private, no-store" },
    });
  } catch (e) { return handleError(e); }
}
