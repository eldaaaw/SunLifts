import { tenantBrand } from "./company";
import { requireTenantId } from "./db";
import { waNumber } from "./phone";
import type { Invited } from "./portal-admin";
import { INVITE_DAYS } from "./portal-types";
import { publicBaseUrl } from "./public-url";

/** رد الدعوة للموظف: الرابط ورسالة واتساب جاهزة يرسلها بنفسه */
export async function inviteReply(req: Request, u: Invited): Promise<{ url: string; wa: string }> {
  const url = `${publicBaseUrl(req)}/portal/invite/${u.token}`, { name } = await tenantBrand(await requireTenantId());
  const text = `${u.name}، ندعوك إلى بوابة عملاء ${name} لمتابعة مصاعد مبانيك.\nافتح الرابط وأنشئ كلمة المرور خلال ${INVITE_DAYS} أيام:\n${url}`;
  return { url, wa: `https://wa.me/${waNumber(u.phone)}?text=${encodeURIComponent(text)}` };
}
