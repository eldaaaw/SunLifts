import { NextResponse } from "next/server";
import { db, withTenant } from "@/lib/db";
import { renderPdf, renderPmVisitPdf } from "@/lib/pdf";
import { activeShareLink } from "@/lib/tenants";
import { clientIp } from "@/lib/client-ip";
import { SlidingWindowLimiter } from "@/lib/rate-limit";
import { getPmVisit } from "@/lib/pm";
import { pmReportName } from "@/lib/pm-types";
import { contentDisposition, documentFileName } from "@/lib/file-name";

export const runtime = "nodejs"; // Puppeteer لا يعمل على Edge
export const dynamic = "force-dynamic";

// GET /s/:token => نسخة العميل PDF عبر رابط مؤقت (مسار عام بلا دخول، محمي بتوقيع وتاريخ انتهاء)
// 20 طلباً في الدقيقة لكل عنوان موثوق (lib/client-ip.ts)، و2000 عنوان كحد أقصى يُحذف منها الأقدم استعمالاً فقط
const limiter = new SlidingWindowLimiter({ limit: 20, windowMs: 60_000, maxKeys: 2000 });
const cache = new Map<string, { pdf: Buffer; at: number }>();
const gone = (status: number) => new NextResponse(status === 429 ? "طلبات كثيرة، حاول بعد دقيقة." : "الرابط غير صالح أو انتهت مدته.", { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  if (limiter.hit((await clientIp()) ?? "unknown")) return gone(429);   // بلا server.mjs (التطوير فقط) حدّ واحد مشترك
  const link = await activeShareLink((await params).token);   // ومنشأته نشطة: الموقوفة تُرد 404 كالرابط غير الصالح
  if (!link) return gone(404);
  return withTenant(link.tenantId, () => serve(link.tenantId, link.docId));
}

async function serve(tenantId: string, id: string): Promise<NextResponse> {
  // نسخة العميل: اسم المبنى في اسم الملف فقط إن اختير إظهاره في العقد (وإلا هو داخلي)
  const doc = (await db.query(
    `select d.status, d.serial_number, c.name as client_name,
            case when (d.meta->>'showBuildingName')::boolean then nullif(btrim(d.internal_name), '') end as building
       from documents d left join clients c on c.id = d.client_id where d.id = $1`, [id])).rows[0];
  if (!doc) return servePmVisit(tenantId, id);
  if (doc.status === "draft") return gone(404);
  const pdf = await cached(`${tenantId}:${id}`, () => renderPdf(id, "full", "contract"));    // نسخة العميل فقط: لا مرفقات ولا نسخة داخلية
  return file(pdf, documentFileName([doc.client_name, doc.building, doc.serial_number]), `${doc.serial_number}.pdf`);
}

/** تقرير زيارة صيانة وقائية: المكتملة فقط */
async function servePmVisit(tenantId: string, id: string): Promise<NextResponse> {
  const v = await getPmVisit(id);
  if (v?.status !== "completed") return gone(404);
  return file(await cached(`${tenantId}:${id}`, () => renderPmVisitPdf(id)), documentFileName(pmReportName(v)), `pm-visit-${v.date}.pdf`);
}

async function cached(key: string, render: () => Promise<Buffer>): Promise<Buffer> {
  let hit = cache.get(key);
  if (!hit || Date.now() - hit.at > 600_000) {
    hit = { pdf: await render(), at: Date.now() };
    cache.set(key, hit);
    if (cache.size > 20) cache.delete(cache.keys().next().value!);
  }
  return hit.pdf;
}
const file = (pdf: Buffer, name: string, ascii: string) => new NextResponse(new Uint8Array(pdf), {
  headers: {
    "Content-Type": "application/pdf", "Content-Disposition": contentDisposition("inline", name, ascii),
    "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer",
  },
});
