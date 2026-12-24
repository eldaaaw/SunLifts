/**
 * أسرار التوقيع: المكان الوحيد الذي يقرأها من البيئة. ثلاثة أسرار مستقلة، فتسريب أحدها أو تبديله لا يمسّ غيره:
 *  - SESSION_SECRET : توقيع كوكي الجلسة (lib/session-cookie.ts).
 *  - RENDER_SECRET  : ما يبقى داخل السيرفر عند توليد PDF: المفتاح الداخلي x-internal-key ورموز صفحات /print.
 *  - LINK_SECRET    : روابط المشاركة الخارجية فقط (/s/… عبر واتساب، lib/share.ts).
 *
 *  - في الإنتاج: الثلاثة إلزامية؛ الناقص خطأ صريح (ويُفشل /api/health) بدل التوقيع بقيمة معروفة. لا سرّ احتياطي قديم.
 *  - خارج الإنتاج: لكل سرّ قيمة تطوير مختلفة، فخلط سرّ بآخر يفشل فوراً عند التطوير.
 *
 * بلا استيرادات، وقراءة كل متغير باسمه الصريح (لا process.env[key])، لأن middleware.ts يستعمله أيضاً.
 */
export type SecretPurpose = "session" | "render" | "link";

export const SECRET_ENV: Record<SecretPurpose, string> = { session: "SESSION_SECRET", render: "RENDER_SECRET", link: "LINK_SECRET" };

const DEV_FALLBACK: Record<SecretPurpose, string> = {
  session: "dev-only-session-secret",
  render: "dev-only-render-secret",
  link: "dev-only-link-secret",
};

const clean = (v: string | undefined) => v?.trim() || undefined;
const isProduction = () => process.env.NODE_ENV === "production";

function dedicated(purpose: SecretPurpose): string | undefined {
  switch (purpose) {
    case "session": return clean(process.env.SESSION_SECRET);
    case "render": return clean(process.env.RENDER_SECRET);
    case "link": return clean(process.env.LINK_SECRET);
  }
}
/** السرّ الذي يُوقَّع ويُتحقق به لهذا الغرض. في الإنتاج بلا سرّه المخصص: خطأ صريح بدل توقيع بقيمة معروفة */
export function secret(purpose: SecretPurpose): string {
  const s = dedicated(purpose);
  if (s) return s;
  if (!isProduction()) return DEV_FALLBACK[purpose];
  throw new Error(`${SECRET_ENV[purpose]} is not set`);
}

/** للفحص الصحي: أسماء الأسرار التي لا يمكن التوقيع بها (فارغة إن كانت كلها سليمة) */
export function missingSecrets(): string[] {
  return (Object.keys(SECRET_ENV) as SecretPurpose[]).filter((p) => {
    try { secret(p); return false; } catch { return true; }
  }).map((p) => SECRET_ENV[p]);
}
