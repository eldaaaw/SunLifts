import { NextResponse } from "next/server";
import { z } from "zod";
import { db, requireTenantId } from "@/lib/db";
import { loadDocument } from "@/lib/documents";
import { audit, requireDoc } from "@/lib/auth";
import { signShare, SHARE_DAYS } from "@/lib/share";
import { waNumber } from "@/lib/phone";
import { computeTotals, contractTotals, money } from "@/lib/totals";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

const body = z.object({ to: z.enum(["client", "agent"]), agentId: z.string().uuid().optional() });

/** عنوان الموقع العام للرابط: PUBLIC_BASE_URL إن وُجد، وإلا من ترويسات الطلب (Cloudflare Tunnel) */
function baseUrl(req: Request) {
  const env = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (env) return env;
  const h = req.headers, host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  return `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
}

// POST /api/documents/:id/share  { to: "client" | "agent", agentId? }
// يُنشئ رابطاً مؤقتاً لنسخة العميل ورسالة واتساب جاهزة، ويسجّل العملية. لا يُرسَل شيء تلقائياً: المستخدم يضغط «إرسال» في واتساب.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const me = await requireDoc(id, "export");   // الإرسال للعميل أو المندوب = تصدير الملف
    const { to, agentId } = body.parse(await req.json());
    const doc = await loadDocument(id);
    if (!doc) throw new HttpError(404, "الوثيقة غير موجودة");
    if (doc.status === "draft") throw new HttpError(409, "اعتمد الوثيقة أولاً قبل إرسالها");
    if (doc.status === "superseded") throw new HttpError(409, "هذه نسخة قديمة. أرسل النسخة الحالية من الوثيقة.");

    const isContract = doc.docType === "contract";
    const kind = isContract ? "عقد الصيانة" : "عرض السعر";
    const { token, expiresAt } = signShare(await requireTenantId(), id);
    const url = `${baseUrl(req)}/s/${token}`;
    const expires = `الرابط صالح لمدة ${SHARE_DAYS} أيام.`;
    let name = doc.client.name, phone = doc.client.phone as string | undefined, text: string;

    if (to === "client") {
      // اسم المرسِل من «بيانات المنشأة» (لا اسم منشأة في الكود)
      const from = doc.settings.companyName.trim() ? ` من ${doc.settings.companyName.trim()}` : "";
      text = `السلام عليكم ${doc.client.name}،\nنرفق لكم ${kind} رقم ${doc.serialNumber}${from}:\n${url}\n${expires}`;
    } else {
      let ag: { id: string; name: string; phone: string | null } | undefined;
      if (isContract) {
        const root = (await db.query(`select root_id from documents where id=$1`, [id])).rows[0].root_id;
        ag = (await db.query(`select a.id, a.name, a.phone from commissions cm join agents a on a.id = cm.agent_id where cm.root_id=$1`, [root])).rows[0];
        if (!ag) throw new HttpError(409, "لا يوجد مندوب مرتبط بهذا العقد");
      } else {
        if (!agentId) throw new HttpError(400, "اختر المندوب");
        ag = (await db.query(`select id, name, phone from agents where id=$1`, [agentId])).rows[0];
        if (!ag) throw new HttpError(404, "المندوب غير موجود");
      }
      name = ag.name; phone = ag.phone ?? undefined;
      const total = isContract ? contractTotals(doc.meta).subtotal : computeTotals(doc.items, doc.vatRate, doc.meta.discount).total;
      text = [`السلام عليكم ${ag.name}،`, `${kind} رقم ${doc.serialNumber}`, `العميل: ${doc.client.name}`, doc.projectLocation ? `الموقع: ${doc.projectLocation}` : "",
        `الإجمالي: ${money(total)} ريال${isContract ? " (غير شامل الضريبة)" : " (شامل الضريبة)"}`, url, expires].filter(Boolean).join("\n");
    }
    const wa = waNumber(phone);
    await audit(me, "document.share", doc.serialNumber ?? id, `${to === "client" ? "للعميل" : "للمندوب"}: ${name}`);
    return NextResponse.json({ url, text, expiresAt, recipient: name, phone: wa, wa: `https://wa.me/${wa ?? ""}?text=${encodeURIComponent(text)}` });
  } catch (e) { return handleError(e); }
}
