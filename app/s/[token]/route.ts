import { NextResponse } from "next/server";
import { db, withTenant } from "@/lib/db";
import { renderPdf } from "@/lib/pdf";
import { activeShareLink } from "@/lib/tenants";
import { clientIp } from "@/lib/client-ip";
import { SlidingWindowLimiter } from "@/lib/rate-limit";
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
  if (!doc || doc.status === "draft") return gone(404);
  const cacheKey = `${tenantId}:${id}`;
  let hit = cache.get(cacheKey);
  if (!hit || Date.now() - hit.at > 600_000) {
    hit = { pdf: await renderPdf(id, "full", "contract"), at: Date.now() };    // نسخة العميل فقط: لا مرفقات ولا نسخة داخلية
    cache.set(cacheKey, hit);
    if (cache.size > 20) cache.delete(cache.keys().next().value!);
  }
  return new NextResponse(new Uint8Array(hit.pdf), {
    headers: {
      "Content-Type": "application/pdf", "Content-Disposition": contentDisposition("inline", documentFileName([doc.client_name, doc.building, doc.serial_number]), `${doc.serial_number}.pdf`),
      "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer",
    },
  });
}
