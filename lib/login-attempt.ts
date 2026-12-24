import { db, requireTenantId, withTenant } from "./db";
import { audit, verifyPassword } from "./auth";
import { HttpError } from "./errors";
import { issueDeviceCookie, verifyDeviceCookie } from "./device-cookie";
import { normalizeCompanyCode } from "./company-code";
import { saudiMobile } from "./phone";
import { soleTenantId, tenantBySlug } from "./tenants";
import {
  ACCOUNT_POLICY, IP_POLICY, checkThrottle, normalizeUsername, pruneThrottle, recordFailure, recordSuccess, throttleKey, throttledMessage,
  type Bucket, type FailureResult,
} from "./login-throttle";

/** لتساوي زمن الرد سواء وُجد المستخدم (أو المنشأة) أم لا */
const DUMMY = "scrypt$00000000000000000000000000000000$" + "0".repeat(128);
/** رسالة واحدة لكل خطأ: رمز منشأة غير معروف، حساب غير موجود أو موقوف، كلمة مرور خاطئة (لا كشف لأيها) */
export const WRONG_CREDENTIALS = "بيانات الدخول غير صحيحة. تحقق من رمز المنشأة واسم المستخدم أو الجوال وكلمة المرور.";
export const COMPANY_REQUIRED = "أدخل رمز المنشأة";

export type LoginResult =
  | { ok: true; user: { id: string; username: string }; deviceCookie: string }
  | { ok: false; status: 401; error: string }
  | { ok: false; status: 429; error: string; retryAfterSec: number };

const ipText = (ip: string | null) => `ip=${ip ?? "unknown"}`;
const bucketKind = (key: string) => key.slice(0, key.indexOf(":"));

async function auditBlocks(who: { id?: string; username?: string }, action: string, target: string, ip: string | null, results: FailureResult[]) {
  for (const r of results) if (r.newlyBlocked && r.blockedUntil)
    await audit(who, action, target, `${ipText(ip)} bucket=${bucketKind(r.key)} failures=${r.failures} until=${r.blockedUntil.toISOString()}`);
}

export type Account = { id: string; username: string; password_hash: string; active: boolean; phone: string };
/** الحساب في المنشأة المربوطة باسم المستخدم أو بجواله (أي صيغة سعودية). الاسم يغلب إن تشابها. للدخول والاستعادة معاً */
export async function findAccount(identifier: string): Promise<Account | undefined> {
  const id = identifier.trim();
  return (await db.query<Account>(
    `select id, username, password_hash, active, phone from users
      where lower(username) = lower($1) or ($2::text is not null and phone = $2)
      order by (lower(username) = lower($1)) desc limit 1`, [id, saudiMobile(id)])).rows[0];
}

/**
 * محاولة دخول كاملة في المنشأة المربوطة (withTenant)، بلا اعتماد على الطلب (يستدعيها loginToCompany، وتُختبر وحدها):
 *  0) المعرّف: اسم المستخدم، أو جوال سعودي بأي صيغة (05… 5… 9665… +9665…). مطابقة الاسم أولاً إن تشابها.
 *  1) الجهاز المعروف لهذا المستخدم يُحسب في دلو جهازه وحده؛ وإلا دلو الحساب في هذه المنشأة + دلو العنوان (إن عُرف عنوان موثوق).
 *  2) إن كان أي دلو مقفلاً: 429 قبل فحص كلمة المرور (لا كشف لصحتها)، ولا تُحسب المحاولة.
 *  3) الخطأ يُحسب في الدلاء نفسها؛ المعرّف غير الموجود يُعامل كالموجود تماماً (لا كشف لوجود الحسابات).
 *  4) النجاح يمسح الدلو الذي استُعمل فقط، ويعيد كوكي الجهاز (نفسه إن كان معروفاً، وإلا جديداً).
 */
export async function attemptLogin(input: {
  identifier: string; password: string; ip: string | null; deviceCookie?: string | null; now?: Date;
}): Promise<LoginResult> {
  const now = input.now ?? new Date();
  const identifier = input.identifier.trim();
  const tenantId = await requireTenantId();
  const phone = saudiMobile(identifier);
  const u = await findAccount(identifier);

  // دلو الحساب: اسم المستخدم الموجود (فالاسم والجوال دلو واحد)، وإلا ما كُتب بصيغته الموحدة
  const subject = u ? u.username : (phone ?? normalizeUsername(identifier));
  const deviceId = verifyDeviceCookie(input.deviceCookie, u?.id);
  const buckets: Bucket[] = deviceId
    ? [{ key: throttleKey.device(deviceId, u!.id), policy: ACCOUNT_POLICY }]
    : [{ key: throttleKey.account(tenantId, subject), policy: ACCOUNT_POLICY }, ...(input.ip ? [{ key: throttleKey.ip(input.ip), policy: IP_POLICY }] : [])];

  const blocked = await checkThrottle(buckets.map((b) => b.key), now);
  if (blocked) return { ok: false, status: 429, error: throttledMessage(blocked.retryAfterSec), retryAfterSec: blocked.retryAfterSec };

  const ok = await verifyPassword(input.password, u?.password_hash ?? DUMMY);
  if (!u || !u.active || !ok) {
    const results = await recordFailure(buckets, now);
    await audit({ username: identifier }, "login.failed", identifier, `${ipText(input.ip)}${deviceId ? " device=known" : ""}`);
    await auditBlocks({ username: identifier }, "login.throttled", identifier, input.ip, results);
    return { ok: false, status: 401, error: WRONG_CREDENTIALS };
  }

  await recordSuccess([buckets[0].key]);          // دلو الجهاز أو الحساب، لا دلو العنوان المشترك
  await pruneThrottle(now);
  return { ok: true, user: { id: u.id, username: u.username }, deviceCookie: deviceId ? input.deviceCookie! : issueDeviceCookie(u.id).value };
}

/**
 * رمز منشأة غير معروف أو منشأة موقوفة: نفس الرد ونفس الزمن تقريباً (فحص كلمة مرور وهمي)، ويُحسب في دلو العنوان فقط
 * (لا حساب ليُحمى، والعنوان يوقف من يجرب رموزاً كثيرة). لا سجل تدقيق: لا منشأة يُكتب فيها.
 */
async function rejectUnknownCompany(password: string, ip: string | null, now: Date): Promise<LoginResult> {
  const buckets: Bucket[] = ip ? [{ key: throttleKey.ip(ip), policy: IP_POLICY }] : [];
  const blocked = await checkThrottle(buckets.map((b) => b.key), now);
  if (blocked) return { ok: false, status: 429, error: throttledMessage(blocked.retryAfterSec), retryAfterSec: blocked.retryAfterSec };
  await verifyPassword(password, DUMMY);
  await recordFailure(buckets, now);
  return { ok: false, status: 401, error: WRONG_CREDENTIALS };
}

export type CompanyLoginResult = LoginResult & { tenant: { id: string; code: string | null } | null };

/**
 * الدخول بثلاثة حقول: رمز المنشأة + اسم المستخدم أو الجوال + كلمة المرور. الرمز الفارغ مقبول فقط حين في التثبيت
 * منشأة واحدة نشطة (التثبيت المحلي لشركة واحدة)، وإلا 400 «أدخل رمز المنشأة». النجاح يعيد المنشأة للجلسة ولتذكّر الرمز.
 */
export async function loginToCompany(input: {
  companyCode?: string | null; identifier: string; password: string; ip: string | null; deviceCookie?: string | null; now?: Date;
}): Promise<CompanyLoginResult> {
  const now = input.now ?? new Date();
  const typed = (input.companyCode ?? "").trim();
  let tenant: { id: string; code: string | null } | null = null;
  if (typed) {
    const code = normalizeCompanyCode(typed);
    const t = code ? await tenantBySlug(code) : null;
    if (t && t.status === "active") tenant = { id: t.id, code };
  } else {
    const sole = await soleTenantId();
    if (!sole) throw new HttpError(400, COMPANY_REQUIRED);
    tenant = { id: sole, code: null };
  }
  if (!tenant) return { ...(await rejectUnknownCompany(input.password, input.ip, now)), tenant: null };
  const t = tenant;
  return withTenant(t.id, async () => ({ ...(await attemptLogin({ ...input, now })), tenant: t }));
}
