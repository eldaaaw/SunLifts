// الضريبة والرقم الضريبي (بلا اعتماد على الخادم: تُستخدم في النموذج وفي الخادم والاستيراد)
import { round2 } from "./totals";

/** نسبة ضريبة القيمة المضافة في المملكة */
export const VAT_RATE = 15;

/** الرقم الضريبي بصيغة هيئة الزكاة والضريبة والجمارك: 15 رقماً، يبدأ بـ 3 وينتهي بـ 3 */
export const ZATCA_VAT_RE = /^3\d{13}3$/;

/** الأرقام العربية والفارسية إلى لاتينية */
export const latinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));

/** ينظّف الرقم الضريبي المُدخل: أرقام لاتينية فقط (تُحذف المسافات والشرطات) */
export const normalizeVat = (raw: string | null | undefined) => latinDigits(raw ?? "").replace(/\D/g, "");

/** رسالة الخطأ للرقم الضريبي، أو null إن كان صحيحاً */
export function vatError(raw: string | null | undefined): string | null {
  const v = normalizeVat(raw);
  if (!v) return "الرقم الضريبي للمورد مطلوب";
  if (v.length !== 15) return `الرقم الضريبي 15 رقماً (المُدخل ${v.length})`;
  if (!v.startsWith("3")) return "الرقم الضريبي يبدأ بالرقم 3";
  if (!v.endsWith("3")) return "الرقم الضريبي ينتهي بالرقم 3";
  return ZATCA_VAT_RE.test(v) ? null : "الرقم الضريبي غير صحيح";
}

/** مبلغ مُدخل («1,250.50»، «١٢٥٠٫٥»، «1250 ر.س») إلى رقم، أو NaN */
export function parseAmount(raw: string | number | null | undefined): number {
  if (typeof raw === "number") return raw;
  const s = latinDigits(String(raw ?? "")).replace(/٫/g, ".").replace(/[٬,\s]/g, "").replace(/(ر\.?س\.?|ريال|SAR|⃁)/gi, "");
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return NaN;
  return Number(s);
}

/** الضريبة والإجمالي من المبلغ قبل الضريبة (مقرّبان إلى هللة) */
export function calcVat(subtotal: number, rate = VAT_RATE): { subtotal: number; vat: number; total: number } {
  const sub = round2(subtotal);
  const vat = round2((sub * rate) / 100);
  return { subtotal: sub, vat, total: round2(sub + vat) };
}
