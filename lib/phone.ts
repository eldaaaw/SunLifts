/** رقم جوال سعودي بصيغة دولية بلا + (للروابط wa.me)، أو null إن لم يكن صالحاً */
export function waNumber(raw: string | undefined | null): string | null {
  let d = (raw ?? "").replace(/[^\d]/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("966")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  return /^5\d{8}$/.test(d) ? `966${d}` : null;
}
/** جوال سعودي للعرض بصيغة محلية مقسّمة «050 123 4567»، وغيره يُعرض كما أُدخل */
export function phoneDisplay(raw: string | undefined | null): string {
  const wa = waNumber(raw);
  if (!wa) return (raw ?? "").trim();
  const d = wa.slice(3);
  return `0${d.slice(0, 2)} ${d.slice(2, 5)} ${d.slice(5)}`;
}
/** رقم للاتصال tel: (يُبقي الأرقام و + فقط) */
export const telNumber = (raw: string | undefined | null) => (raw ?? "").replace(/[^\d+]/g, "");
/**
 * مفتاح مطابقة الجوال: آخر 9 أرقام (بعد تحويل الأرقام الهندية)، فـ 0501234567 و+966501234567 و٠٥٠١٢٣٤٥٦٧ رقم واحد.
 * أقل من 9 أرقام = لا مفتاح (لا يُطابَق). نفس القاعدة في SQL: PHONE_KEY_SQL.
 */
export function phoneKey(raw: string | undefined | null): string {
  const d = (raw ?? "").replace(/[٠-٩]/g, (x) => String("٠١٢٣٤٥٦٧٨٩".indexOf(x))).replace(/\D/g, "");
  return d.length >= 9 ? d.slice(-9) : "";
}
/** مفتاح الجوال لعمود في SQL (مطابق لـ phoneKey) */
export const PHONE_KEY_SQL = (col: string) => `right(regexp_replace(translate(coalesce(${col}, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\\D', '', 'g'), 9)`;
/**
 * جوال سعودي بالصيغة المحفوظة في users.phone «05XXXXXXXX»، أو null إن لم يكن جوالاً سعودياً.
 * يقبل 05… و5… و9665… و+9665… و009665… بمسافات وشرطات وأقواس وأرقام هندية/فارسية. أي حرف آخر = ليس جوالاً
 * (فاسم المستخدم «ali5» لا يُقرأ رقماً). مطابق لـ normalize_sa_mobile في القاعدة (ترحيل 004).
 */
export function saudiMobile(raw: string | undefined | null): string | null {
  const s = (raw ?? "").replace(/[٠-٩]/g, (x) => String("٠١٢٣٤٥٦٧٨٩".indexOf(x))).replace(/[۰-۹]/g, (x) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(x)));
  if (!/^\s*\+?[0-9\s()-]+$/.test(s)) return null;
  const d = s.replace(/\D/g, "").replace(/^00/, "").replace(/^966/, "").replace(/^0/, "");
  return /^5\d{8}$/.test(d) ? `0${d}` : null;
}
