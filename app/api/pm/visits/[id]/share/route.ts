import { NextResponse } from "next/server";
import { requireTenantId } from "@/lib/db";
import { getPmVisit } from "@/lib/pm";
import { audit, requirePerm } from "@/lib/auth";
import { companyBrand } from "@/lib/company";
import { slashDate } from "@/lib/dates";
import { publicBaseUrl } from "@/lib/public-url";
import { signShare, SHARE_DAYS } from "@/lib/share";
import { waNumber } from "@/lib/phone";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

// POST /api/pm/visits/:id/share  => رابط مؤقت لتقرير الزيارة ورسالة واتساب جاهزة. لا يُرسَل شيء تلقائياً
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("visits.manage");   // إرسال خارج النظام: لمن ينفّذ الزيارات، لا لمن يعرضها فقط
    const v = await getPmVisit((await params).id);
    if (!v) throw new HttpError(404, "الزيارة غير موجودة");
    if (v.status !== "completed") throw new HttpError(409, "أنهِ الزيارة أولاً قبل إرسال تقريرها");
    const { token, expiresAt } = signShare(await requireTenantId(), v.id);
    const url = `${publicBaseUrl(req)}/s/${token}`;
    const from = (await companyBrand()).companyName.trim();
    const text = [`السلام عليكم ${v.clientName}،`, `نرفق لكم تقرير زيارة الصيانة الوقائية بتاريخ ${slashDate(v.date)}${v.siteName ? ` (${v.siteName})` : ""}${from ? ` من ${from}` : ""}:`, url, `الرابط صالح لمدة ${SHARE_DAYS} أيام.`].join("\n");
    const wa = waNumber(v.clientPhone);
    await audit(me, "pm.visit.share", v.id, v.clientName);
    return NextResponse.json({ url, text, expiresAt, wa: `https://wa.me/${wa ?? ""}?text=${encodeURIComponent(text)}` });
  } catch (e) { return handleError(e); }
}
