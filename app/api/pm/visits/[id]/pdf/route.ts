import { NextResponse } from "next/server";
import { getPmVisit } from "@/lib/pm";
import { pmReportName } from "@/lib/pm-types";
import { renderPmVisitPdf } from "@/lib/pdf";
import { contentDisposition, documentFileName } from "@/lib/file-name";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs"; // Puppeteer لا يعمل على Edge

// GET /api/pm/visits/:id/pdf  => تقرير الزيارة المكتملة
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("visits.view");
    const v = await getPmVisit((await params).id);
    if (!v) throw new HttpError(404, "الزيارة غير موجودة");
    if (v.status !== "completed") throw new HttpError(409, "التقرير متاح بعد إنهاء الزيارة");
    const pdf = await renderPmVisitPdf(v.id);
    await audit(me, "pm.visit.pdf", v.id, v.title);
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": contentDisposition("attachment", documentFileName(pmReportName(v)), `pm-visit-${v.date}.pdf`), "Cache-Control": "private, no-store" },
    });
  } catch (e) { return handleError(e); }
}
