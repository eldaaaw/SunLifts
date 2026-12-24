import { audit } from "./auth";
import { pgErrorCode, unbound, withTenant } from "./db";
import { normalizeCompanyCode } from "./company-code";
import { hashPassword, USERNAME, USERNAME_HINT } from "./password";
import { saudiMobile } from "./phone";
import { tenantBySlug } from "./tenants";
import { checkThrottle, recordFailure, throttledMessage, type Bucket, type Policy } from "./login-throttle";

/**
 * التسجيل الذاتي لمنشأة جديدة (Phase 4B.3): /signup و POST /api/signup و GET /api/signup/slug.
 * مغلق افتراضياً: يُفتح بـ SIGNUP_ENABLED=true في نشر SaaS فقط. التثبيت المحلي لشركة واحدة لا يضبطه أبداً (منشأة ثانية
 * تُلغي الدخول بلا رمز المنشأة). الإنشاء الفعلي في signup_tenant (ترحيل 007): منشأة + مالكها في معاملة واحدة.
 */
export const signupEnabled = () => process.env.SIGNUP_ENABLED === "true";
/** بعد التسجيل: أول صفحة للمالك (خطوات تجهيز المنشأة) */
export const AFTER_SIGNUP = "/onboarding";

/** نفس قائمة reserved_slugs() في القاعدة (اختبار lifecycle يطابقهما) */
export const RESERVED_SLUGS = ["admin", "api", "app", "www", "support", "help", "login", "signup", "default", "demo", "test", "status",
  "billing", "docs", "mail", "static", "tv", "s", "print", "root", "system"] as const;

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
/** حدود التسجيل (في auth_throttle، مشتركة بين نسخ التطبيق). تُحسب كل محاولة صالحة الشكل، نجحت أو لا */
export const SIGNUP_IP_POLICY: Policy = { kind: "window", limit: 3, windowMs: DAY, blockMs: DAY };
export const SIGNUP_PHONE_POLICY: Policy = { kind: "window", limit: 3, windowMs: 30 * DAY, blockMs: 30 * DAY };
export const SIGNUP_GLOBAL_POLICY: Policy = { kind: "window", limit: 30, windowMs: HOUR, blockMs: HOUR };
export const SLUG_CHECK_POLICY: Policy = { kind: "window", limit: 60, windowMs: 15 * MIN, blockMs: 15 * MIN };
export const signupKey = {
  ip: (ip: string) => `signup:ip:${ip}`,
  phone: (phone: string) => `signup:phone:${phone}`,
  global: "signup:global",
  slugCheck: (ip: string) => `slugcheck:ip:${ip}`,
};

export type SlugCheck = { ok: true; code: string } | { ok: false; reason: "invalid" | "reserved" | "taken"; message: string };
const SLUG_MESSAGES = {
  invalid: "رمز المنشأة: حروف إنجليزية صغيرة وأرقام وشرطة (حتى 40)، لا يبدأ ولا ينتهي بشرطة",
  reserved: "هذا الرمز محجوز، اختر رمزاً آخر",
  taken: "هذا الرمز مستخدم لمنشأة أخرى",
} as const;

/** هل يصلح الرمز لمنشأة جديدة (الصيغة، الحجز، التكرار) */
export async function checkSlug(raw: string | null | undefined): Promise<SlugCheck> {
  const code = normalizeCompanyCode(raw);
  if (!code) return { ok: false, reason: "invalid", message: SLUG_MESSAGES.invalid };
  if ((RESERVED_SLUGS as readonly string[]).includes(code)) return { ok: false, reason: "reserved", message: SLUG_MESSAGES.reserved };
  if (await tenantBySlug(code)) return { ok: false, reason: "taken", message: SLUG_MESSAGES.taken };
  return { ok: true, code };
}

/** فحص التوفر أثناء الكتابة: محدود لكل عنوان (لا لكشف قائمة المنشآت بالتخمين) */
export async function slugAvailability(raw: string | null | undefined, ip: string | null, now = new Date()):
  Promise<SlugCheck | { ok: false; reason: "throttled"; message: string; retryAfterSec: number }> {
  const buckets: Bucket[] = ip ? [{ key: signupKey.slugCheck(ip), policy: SLUG_CHECK_POLICY }] : [];
  const blocked = await checkThrottle(buckets.map((b) => b.key), now);
  if (blocked) return { ok: false, reason: "throttled", message: throttledMessage(blocked.retryAfterSec), retryAfterSec: blocked.retryAfterSec };
  await recordFailure(buckets, now);
  return checkSlug(raw);
}

export type SignupInput = {
  companyName: string; companyCode: string; ownerName: string; username: string; phone: string; password: string;
  terms: boolean; website?: string;                 // website: حقل فخ مخفي (البشر لا يرونه فلا يملؤونه)
};
export type SignupResult =
  | { ok: true; tenantId: string; userId: string; code: string; decoy?: false }
  | { ok: true; decoy: true }                       // فخ مُلئ: رد يشبه النجاح، ولا شيء أُنشئ
  | { ok: false; status: 400 | 409 | 429; error: string; field?: keyof SignupInput; retryAfterSec?: number };

const fail = (status: 400 | 409, error: string, field?: keyof SignupInput): SignupResult => ({ ok: false, status, error, field });
/** رسائل أخطاء signup_tenant (تحقق القاعدة نفسه، للطرف الذي يتجاوز تحقق التطبيق) */
const DB_ERRORS: Record<string, [400 | 409, string, keyof SignupInput]> = {
  slug_invalid: [400, SLUG_MESSAGES.invalid, "companyCode"],
  slug_reserved: [409, SLUG_MESSAGES.reserved, "companyCode"],
  slug_taken: [409, SLUG_MESSAGES.taken, "companyCode"],
  terms_required: [400, "الموافقة على الشروط مطلوبة", "terms"],
  name_invalid: [400, "اسم المنشأة مطلوب", "companyName"],
  username_invalid: [400, USERNAME_HINT, "username"],
  display_invalid: [400, "اسمك مطلوب", "ownerName"],
  phone_invalid: [400, "رقم الجوال: جوال سعودي مثل 05XXXXXXXX", "phone"],
  password_invalid: [400, "كلمة المرور غير صالحة", "password"],
};

/**
 * منشأة جديدة ومالكها: تحقق الحقول، ثم حدود المحاولات (العنوان والجوال والإجمالي)، ثم signup_tenant في معاملة واحدة.
 * المتصل (المسار) ينشئ الجلسة وكوكي الجهاز والرمز بعد النجاح.
 */
export async function signup(input: SignupInput, ctx: { ip: string | null; now?: Date }): Promise<SignupResult> {
  const now = ctx.now ?? new Date();
  if ((input.website ?? "").trim()) return { ok: true, decoy: true };

  const companyName = input.companyName.trim(), ownerName = input.ownerName.trim(), username = input.username.trim();
  if (companyName.length < 2 || companyName.length > 200) return fail(400, "اسم المنشأة مطلوب (حرفان فأكثر)", "companyName");
  const slug = await checkSlug(input.companyCode);
  if (!slug.ok) return fail(slug.reason === "invalid" ? 400 : 409, slug.message, "companyCode");
  if (!ownerName || ownerName.length > 100) return fail(400, "اسمك مطلوب", "ownerName");
  if (!USERNAME.test(username)) return fail(400, USERNAME_HINT, "username");
  const phone = saudiMobile(input.phone);
  if (!phone) return fail(400, "رقم الجوال: جوال سعودي مثل 05XXXXXXXX", "phone");
  if (input.password.length < 10 || input.password.length > 200) return fail(400, "كلمة المرور 10 أحرف فأكثر", "password");
  if (!input.terms) return fail(400, "الموافقة على الشروط مطلوبة", "terms");

  const buckets: Bucket[] = [
    { key: signupKey.global, policy: SIGNUP_GLOBAL_POLICY },
    { key: signupKey.phone(phone), policy: SIGNUP_PHONE_POLICY },
    ...(ctx.ip ? [{ key: signupKey.ip(ctx.ip), policy: SIGNUP_IP_POLICY }] : []),
  ];
  const blocked = await checkThrottle(buckets.map((b) => b.key), now);
  if (blocked) return { ok: false, status: 429, error: throttledMessage(blocked.retryAfterSec), retryAfterSec: blocked.retryAfterSec };
  await recordFailure(buckets, now);

  let row: { tenant_id: string; user_id: string };
  try {
    row = (await unbound.query(`select tenant_id, user_id from signup_tenant($1, $2, $3, $4, $5, $6, $7)`,
      [slug.code, companyName, username, ownerName, await hashPassword(input.password), phone, true])).rows[0];
  } catch (e) {
    const known = DB_ERRORS[(e as Error).message];
    if (known) return fail(...known);
    if (pgErrorCode(e) === "23505") return fail(409, SLUG_MESSAGES.taken, "companyCode");   // تسابق على الرمز نفسه
    throw e;
  }
  await withTenant(row.tenant_id, () => audit({ id: row.user_id, username }, "tenant.signup", slug.code, `ip=${ctx.ip ?? "unknown"}`));
  return { ok: true, tenantId: row.tenant_id, userId: row.user_id, code: slug.code };
}
