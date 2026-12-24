/**
 * رمز المنشأة (tenants.slug) في الدخول: يُكتب في صفحة الدخول، ويُتذكَّر على الجهاز بعد أول دخول ناجح (كوكي غير موقّع:
 * يملأ الحقل ويختار شعار صفحة الدخول فقط، ولا يربط أي بيانات؛ المستأجر بعد الدخول من الجلسة وحدها).
 */
export const COMPANY_COOKIE = "company";
const MAX_AGE = 400 * 24 * 60 * 60;   // أقصى ما تقبله المتصفحات

export const SLUG = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;
/** الرمز بصيغته المحفوظة (حروف صغيرة بلا مسافات)، أو null إن لم يكن رمزاً صالحاً */
export function normalizeCompanyCode(raw: string | undefined | null): string | null {
  const s = (raw ?? "").trim().toLowerCase();
  return SLUG.test(s) ? s : null;
}
export const companyCookieOptions = (secure: boolean) =>
  ({ httpOnly: true, sameSite: "lax" as const, secure, path: "/", maxAge: MAX_AGE });
