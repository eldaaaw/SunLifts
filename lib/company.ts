import { cache } from "react";
import { cookies } from "next/headers";
import { db, type Queryable, optionalTenantId, withTenant } from "./db";
import { HttpError } from "./errors";
import { COMPANY_COOKIE } from "./company-code";
import { soleTenantId, tenantBySlug } from "./tenants";
import {
  bankGaps, brandName, companyVatError, crError, gapsText, ibanError, identityGaps, normalizeCr, normalizeIban,
  type CompanyProfile,
} from "./company-identity";
import { normalizeVat } from "./vat";

/**
 * بيانات المنشأة (company_settings، صف واحد). لا هوية منشأة في الكود: الاسم والأرقام والبنك والشعار من هنا فقط (ترحيل 061).
 * التثبيت الجديد يبدأ فارغاً؛ اعتماد الوثائق والخطابات الرسمية يُرفض بـ 409 حتى تكتمل (requireCompanyIdentity / requireBankDetails).
 */
type Q = Queryable;
const s = (v: unknown) => (typeof v === "string" ? v : "");

export async function loadCompany(q: Q = db): Promise<CompanyProfile> {
  const r = (await q.query(`select * from company_settings where id = 1`)).rows[0] ?? {};
  return {
    companyName: s(r.company_name), taxLegalName: s(r.tax_legal_name), vatNumber: s(r.vat_number), crNumber: s(r.cr_number),
    address: s(r.address), postalCode: s(r.postal_code), hqText: s(r.hq_text), phone: s(r.phone), email: s(r.email),
    signerName: s(r.signer_name), signerTitle: s(r.signer_title), signerPhone: s(r.signer_phone),
    bankBeneficiary: s(r.bank_beneficiary), bankName: s(r.bank_name), bankIban: s(r.bank_iban),
    quotePrefix: s(r.serial_prefixes?.quote) || "QUO", contractPrefix: s(r.serial_prefixes?.contract) || "ELEV",
    vatRate: Number(r.vat_rate ?? 15), configuredAt: r.configured_at ? new Date(r.configured_at).toISOString() : null,
  };
}

/**
 * الاسم والشعار والتواصل للواجهة (مرة واحدة لكل طلب). المستأجر: مستأجر الطلب؛ وقبل الدخول رمز المنشأة المتذكَّر على الجهاز
 * (lib/company-code.ts) ثم المنشأة الوحيدة في التثبيت إن وُجدت؛ وإلا اسم المنتج بلا شعار. روابط الصور العامة تحمل رمز
 * المنشأة (t=) فتُعرض بلا جلسة (صفحة الدخول ولوحة التلفاز).
 */
async function rememberedTenantId(): Promise<string | null> {
  try {
    const t = await tenantBySlug((await cookies()).get(COMPANY_COOKIE)?.value);
    return t?.status === "active" ? t.id : null;
  } catch { return null; }             // خارج طلب (سكربت أو اختبار)
}
/** هوية منشأة بعينها (البوابة: منشأة جلستها، لا منشأة الطلب) */
export const tenantBrand = (tenantId: string) => withTenant(tenantId, async () => {
  const r = (await db.query(`select c.company_name, c.email, c.phone, c.logo_url, c.logo_header_url, c.icon_url, t.slug
                               from company_settings c join tenants t on t.id = c.tenant_id`)).rows[0] ?? {};
  const pub = (u: unknown) => { const v = s(u).trim(); return v ? `${v}${v.includes("?") ? "&" : "?"}t=${encodeURIComponent(s(r.slug))}` : null; };
  return { name: brandName(r.company_name), companyName: s(r.company_name).trim(), email: s(r.email).trim(), phone: s(r.phone).trim(),
    logoUrl: pub(r.logo_url), logoHeaderUrl: pub(r.logo_header_url), iconUrl: pub(r.icon_url) };
});
export const companyBrand = cache(async () => {
  const neutral = { name: brandName(""), companyName: "", email: "", phone: "", logoUrl: null, logoHeaderUrl: null, iconUrl: null };
  try {
    const tenantId = (await optionalTenantId()) ?? (await rememberedTenantId()) ?? (await soleTenantId());
    if (!tenantId) return neutral;
    return await tenantBrand(tenantId);
  } catch {
    return neutral;
  }
});

const FIX = "أكملها من «الإدارة ← بيانات المنشأة».";
/** يرفض (409) ما يصدر باسم المنشأة رسمياً إن نقصت هويتها. docVatRate: نسبة ضريبة الوثيقة إن اختلفت */
export async function requireCompanyIdentity(q: Q = db, docVatRate?: number): Promise<CompanyProfile> {
  const p = await loadCompany(q);
  const gaps = identityGaps(p, docVatRate);
  if (gaps.length) throw new HttpError(409, `بيانات المنشأة ناقصة (${gapsText(gaps)}). ${FIX}`);
  return p;
}
/** خطاب المطالبة المالية: الهوية وبيانات البنك معاً */
export async function requireBankDetails(q: Q = db): Promise<CompanyProfile> {
  const p = await requireCompanyIdentity(q);
  const gaps = bankGaps(p);
  if (gaps.length) throw new HttpError(409, `بيانات البنك لخطاب المطالبة ناقصة (${gapsText(gaps)}). ${FIX}`);
  return p;
}

/** ما ينقص الآن (للتنبيه في الواجهة) */
export async function companyStatus(q: Q = db) {
  const p = await loadCompany(q);
  return { identity: identityGaps(p), bank: bankGaps(p) };
}

/* ---------------- التحرير (الإدارة) ---------------- */
const LIMITS: Record<string, [string, number]> = {
  companyName: ["اسم المنشأة", 200], taxLegalName: ["الاسم النظامي", 200], address: ["العنوان", 300], postalCode: ["الرمز البريدي", 20],
  hqText: ["نص المقر في العقد", 500], phone: ["الهاتف", 30], email: ["البريد الإلكتروني", 200],
  signerName: ["اسم المفوض بالتوقيع", 100], signerTitle: ["صفة المفوض", 100], signerPhone: ["جوال المفوض", 30],
  bankBeneficiary: ["اسم المستفيد", 200], bankName: ["اسم البنك", 100],
};
export type CompanyInput = Omit<CompanyProfile, "vatRate" | "configuredAt">;
export const BANK_FIELDS = ["bankBeneficiary", "bankName", "bankIban"] as const;

/** يتحقق من المُدخل ويعيده منظَّفاً، أو يرمي 400 بأول خطأ */
export function checkCompanyInput(raw: Record<string, unknown>, vatRate: number): CompanyInput {
  const out: Record<string, string> = {};
  for (const [k, [label, max]] of Object.entries(LIMITS)) {
    const v = typeof raw[k] === "string" ? (raw[k] as string).replace(/[ \t]+/g, " ").trim() : "";
    if (v.length > max) throw new HttpError(400, `${label} طويل جداً (الحد ${max} حرفاً)`);
    out[k] = v;
  }
  if (!out.companyName) throw new HttpError(400, "اسم المنشأة مطلوب");
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) throw new HttpError(400, "البريد الإلكتروني غير صحيح");
  const vat = normalizeVat(raw.vatNumber as string);
  const vErr = companyVatError(vat, vatRate);
  if (vErr) throw new HttpError(400, vErr);
  const cr = normalizeCr(raw.crNumber as string);
  if (cr && crError(cr)) throw new HttpError(400, crError(cr)!);
  const iban = normalizeIban(raw.bankIban as string);
  if (iban && ibanError(iban)) throw new HttpError(400, ibanError(iban)!);
  const prefix = (k: string, label: string, fallback: string) => {
    const v = (typeof raw[k] === "string" ? (raw[k] as string) : "").trim().toUpperCase() || fallback;
    if (!/^[A-Z][A-Z0-9]{1,9}$/.test(v)) throw new HttpError(400, `${label}: حروف لاتينية كبيرة وأرقام (2 إلى 10)، تبدأ بحرف`);
    return v;
  };
  return { ...(out as Omit<CompanyInput, "vatNumber" | "crNumber" | "bankIban" | "quotePrefix" | "contractPrefix">),
    vatNumber: vat, crNumber: cr, bankIban: iban,
    quotePrefix: prefix("quotePrefix", "بادئة عروض الأسعار", "QUO"), contractPrefix: prefix("contractPrefix", "بادئة العقود القديمة", "ELEV") };
}

/** يحفظ بيانات المنشأة ويعيد الحقول التي تغيّرت (للسجل). configured_at يُضبط عند الاكتمال ويُمحى إن نقصت الهوية */
export async function updateCompany(input: CompanyInput, q: Q = db): Promise<{ changed: (keyof CompanyInput)[]; profile: CompanyProfile }> {
  const before = await loadCompany(q);
  const changed = (Object.keys(input) as (keyof CompanyInput)[]).filter((k) => input[k] !== before[k]);
  const complete = identityGaps({ ...before, ...input }).length === 0;
  const nul = (v: string) => v || null;
  await q.query(
    `update company_settings set company_name = $1, tax_legal_name = $2, vat_number = $3, cr_number = $4, address = $5, postal_code = $6, hq_text = $7,
            phone = $8, email = $9, signer_name = $10, signer_title = $11, signer_phone = $12, bank_beneficiary = $13, bank_name = $14, bank_iban = $15,
            serial_prefixes = serial_prefixes || jsonb_build_object('quote', $16::text, 'contract', $17::text),
            configured_at = case when $18::boolean then coalesce(configured_at, now()) else null end
      where id = 1`,
    [input.companyName, nul(input.taxLegalName), nul(input.vatNumber), nul(input.crNumber), nul(input.address), nul(input.postalCode), nul(input.hqText),
     nul(input.phone), nul(input.email), nul(input.signerName), nul(input.signerTitle), nul(input.signerPhone),
     nul(input.bankBeneficiary), nul(input.bankName), nul(input.bankIban), input.quotePrefix, input.contractPrefix, complete]);
  return { changed, profile: await loadCompany(q) };
}
