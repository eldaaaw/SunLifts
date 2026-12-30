import { audit } from "@/lib/auth";
import { requireBankDetails } from "@/lib/company";
import { todayRiyadh } from "@/lib/dates";
import { HttpError } from "@/lib/errors";
import { contentDisposition, documentFileName } from "@/lib/file-name";
import { renderClientStatementPdf } from "@/lib/pdf";
import { limitPortalPdf, portalActor, portalRoute } from "@/lib/portal-auth";
import { portalStatement } from "@/lib/portal-data";

export const runtime = "nodejs"; // Puppeteer لا يعمل على Edge

// GET /portal/api/statement  كشف حساب مبانيه الممنوحة فقط. النطاق يُعاد حسابه في صفحة الطباعة من رمزها الموقَّع
export const GET = () => portalRoute(async (me) => {
  const st = await portalStatement(me), day = todayRiyadh();
  if (!st.lines.length) throw new HttpError(409, "لا رصيد مستحق على مبانيك");
  await requireBankDetails().catch((e) => { if (e instanceof HttpError) throw new HttpError(409, "كشف الحساب غير متاح للتحميل الآن. تواصل مع شركة الصيانة."); throw e; });
  limitPortalPdf(me);
  const pdf = await renderClientStatementPdf(me.clientId, me.id);
  await audit(portalActor(me), "portal.statement", me.id, me.clientName);
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": contentDisposition("attachment", documentFileName(["كشف حساب", me.clientName, day]), `statement-${day}.pdf`), "Cache-Control": "private, no-store" } });
}, { finance: true });
