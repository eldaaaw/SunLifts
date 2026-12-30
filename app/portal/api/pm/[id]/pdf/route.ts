import { audit } from "@/lib/auth";
import { contentDisposition, documentFileName } from "@/lib/file-name";
import { renderPmVisitPdf } from "@/lib/pdf";
import { pmReportName } from "@/lib/pm-types";
import { limitPortalPdf, portalActor, portalRoute } from "@/lib/portal-auth";
import { portalReportVisit } from "@/lib/portal-data";

export const runtime = "nodejs"; // Puppeteer لا يعمل على Edge

// GET /portal/api/pm/:id/pdf  تقرير زيارة مكتملة كل مبانيها ممنوحة
export const GET = (_req: Request, { params }: { params: Promise<{ id: string }> }) => portalRoute(async (me) => {
  const v = await portalReportVisit(me, (await params).id);
  limitPortalPdf(me);
  const pdf = await renderPmVisitPdf(v.id);
  await audit(portalActor(me), "portal.pm.pdf", v.id, v.title);
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": contentDisposition("attachment", documentFileName(pmReportName({ clientName: me.clientName, siteName: v.siteName, date: v.date })), `pm-visit-${v.date}.pdf`), "Cache-Control": "private, no-store" } });
});
