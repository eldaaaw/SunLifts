import { timingSafeEqual } from "crypto";
import { headers } from "next/headers";
import { CLIENT_IP_HEADER, SHIM_ENV, SHIM_HEADER } from "./client-ip-core.mjs";

/**
 * عنوان العميل كما حدده server.mjs (انظر lib/client-ip-core.mjs). يُقبل فقط إن حمل الطلب رمز التشغيل الحالي
 * (يضعه server.mjs في البيئة عند بدايته، ويكتبه في كل طلب بعد حذف ما أرسله العميل)، فلا يمكن انتحاله من الخارج.
 *
 * null = لا عنوان موثوق (التطبيق يعمل بـ next dev أو next start مباشرة): الحدود المبنية على العنوان تُتخطّى
 * بدل أن تصير حداً واحداً مشتركاً لكل المستخدمين. في الإنتاج يُفشل /api/health هذا الوضع (shimActive).
 */
export const shimActive = () => !!process.env[SHIM_ENV];

export async function clientIp(): Promise<string | null> {
  const token = process.env[SHIM_ENV];
  if (!token) return null;
  const h = await headers();
  const got = Buffer.from(h.get(SHIM_HEADER) ?? ""), want = Buffer.from(token);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  return h.get(CLIENT_IP_HEADER) || null;
}
