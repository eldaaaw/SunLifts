// هوية المنشأة: قواعد بلا اتصال بالقاعدة (تُستخدم في نموذج «بيانات المنشأة» وفي الخادم). ترحيل 061.
import { latinDigits, normalizeVat, vatError } from "./vat";

/** اسم المنتج المحايد حين لا يوجد اسم منشأة بعد (التثبيت الجديد) */
export const PRODUCT_NAME = "نظام إدارة المصاعد";
/** اسم العرض: اسم المنشأة، وإلا اسم المنتج */
export const brandName = (companyName: string | null | undefined) => companyName?.trim() || PRODUCT_NAME;

/** بيانات المنشأة كما يحررها المدير (القيم الخام، بلا بدائل العرض) */
export type CompanyProfile = {
  companyName: string; taxLegalName: string; vatNumber: string; crNumber: string;
  address: string; postalCode: string; hqText: string; phone: string; email: string;
  signerName: string; signerTitle: string; signerPhone: string;
  bankBeneficiary: string; bankName: string; bankIban: string;
  quotePrefix: string; contractPrefix: string;
  vatRate: number; configuredAt: string | null;
};

/** السجل التجاري / الرقم الموحد: 10 أرقام */
export const normalizeCr = (raw: string | null | undefined) => latinDigits(raw ?? "").replace(/\D/g, "");
export function crError(raw: string | null | undefined): string | null {
  const v = normalizeCr(raw);
  if (!v) return "رقم السجل التجاري مطلوب";
  return /^\d{10}$/.test(v) ? null : `رقم السجل التجاري 10 أرقام (المُدخل ${v.length})`;
}

/** الرقم الضريبي للمنشأة: مطلوب صحيحاً إلا إن كانت نسبة الضريبة صفراً (فيُقبل فارغاً) */
export function companyVatError(raw: string | null | undefined, vatRate: number): string | null {
  if (!normalizeVat(raw)) return vatRate > 0 ? "الرقم الضريبي للمنشأة مطلوب (نسبة الضريبة أكبر من صفر)" : null;
  return vatError(raw)?.replace("للمورد ", "") ?? null;
}

/** الآيبان: بلا مسافات وبأحرف كبيرة */
export const normalizeIban = (raw: string | null | undefined) => latinDigits(raw ?? "").replace(/\s+/g, "").toUpperCase();
/** آيبان سعودي: SA + رقمان للتحقق + 20 خانة (24 إجمالاً)، ويُتحقق من رقمه بخوارزمية mod-97 (ISO 13616) */
export function ibanError(raw: string | null | undefined): string | null {
  const v = normalizeIban(raw);
  if (!v) return "رقم الآيبان مطلوب";
  if (!v.startsWith("SA")) return "الآيبان السعودي يبدأ بـ SA";
  if (v.length !== 24) return `الآيبان السعودي 24 خانة (المُدخل ${v.length})`;
  if (!/^SA\d{2}[0-9A-Z]{20}$/.test(v)) return "الآيبان يحتوي على رموز غير صالحة";
  const moved = v.slice(4) + v.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const n = ch >= "A" ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of n) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1 ? null : "رقم الآيبان غير صحيح (خانة التحقق لا تطابق)";
}

/**
 * ما ينقص لإصدار وثيقة رسمية (اعتماد عقد أو عرض، وورق رسمي، وخطابات): الاسم، والاسم النظامي، والسجل التجاري،
 * والرقم الضريبي إن كانت الضريبة أكبر من صفر (نسبة المنشأة أو الوثيقة). يعيد قائمة بأسماء الحقول الناقصة.
 */
export function identityGaps(p: Pick<CompanyProfile, "companyName" | "taxLegalName" | "crNumber" | "vatNumber" | "vatRate">, docVatRate?: number): string[] {
  const gaps: string[] = [];
  if (!p.companyName.trim()) gaps.push("اسم المنشأة");
  if (!p.taxLegalName.trim()) gaps.push("الاسم النظامي");
  if (crError(p.crNumber)) gaps.push("رقم السجل التجاري");
  if (companyVatError(p.vatNumber, Math.max(p.vatRate, docVatRate ?? 0))) gaps.push("الرقم الضريبي");
  return gaps;
}
/** ما ينقص من بيانات البنك لخطاب المطالبة المالية */
export function bankGaps(p: Pick<CompanyProfile, "bankBeneficiary" | "bankName" | "bankIban">): string[] {
  const gaps: string[] = [];
  if (!p.bankBeneficiary.trim()) gaps.push("اسم المستفيد");
  if (!p.bankName.trim()) gaps.push("اسم البنك");
  if (ibanError(p.bankIban)) gaps.push("رقم الآيبان");
  return gaps;
}
export const gapsText = (gaps: string[]) => gaps.join("، ");

/** اسم المنشأة بين علامتي تنصيص في النصوص القانونية: «شركة "س"» إن بدأ بكلمة شركة، وإلا «"س"» */
export function quotedCompany(name: string): string {
  const n = name.trim();
  const m = /^(شركة|مؤسسة)\s+(.+)$/.exec(n);
  return m ? `${m[1]} "${m[2]}"` : `"${n}"`;
}
