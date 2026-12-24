import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { audit, destroyUserSessions } from "./auth";
import { db, unbound, withTenant } from "./db";
import { normalizeCompanyCode } from "./company-code";
import { findAccount } from "./login-attempt";
import { checkPasswordStrength, hashPassword } from "./password";
import { notifier } from "./notify";
import { secret } from "./secrets";
import { activeTenantBySlug, soleTenantId } from "./tenants";
import { checkThrottle, clearLoginThrottle, recordFailure, throttledMessage, type Bucket, type Policy } from "./login-throttle";

/**
 * استعادة كلمة المرور برمز يصل إلى جوال الحساب، وتوثيق جوال مالك المنشأة (Phase 4B.5). الرموز في verification_codes:
 * 6 أرقام، صالحة 10 دقائق، 5 محاولات، لمرة واحدة، ويُحفظ HMAC للرمز لا الرمز. طلب جديد يُبطل ما قبله.
 * الرد على الطلب واحد دائماً (لا كشف لوجود منشأة أو حساب أو جوال)، والإرسال يحدث فقط لحساب نشط له جوال.
 * بلا قناة إرسال (lib/notify.ts) لا استعادة: الصفحة توجّه إلى مدير المنشأة (يعيد تعيينها من «الإدارة» كلمة مرور مؤقتة).
 */
export const CODE_TTL_MS = 10 * 60_000;
export const MAX_CODE_ATTEMPTS = 5;
const MIN = 60_000, HOUR = 60 * MIN;
export const RESET_REQUEST_ACCOUNT_POLICY: Policy = { kind: "window", limit: 3, windowMs: HOUR, blockMs: HOUR };
export const RESET_REQUEST_IP_POLICY: Policy = { kind: "window", limit: 10, windowMs: HOUR, blockMs: HOUR };
export const RESET_VERIFY_IP_POLICY: Policy = { kind: "window", limit: 30, windowMs: 15 * MIN, blockMs: 15 * MIN };
export const recoveryKey = {
  account: (tenantId: string, userId: string) => `reset:acct:${tenantId}:${userId}`,
  ip: (ip: string) => `reset:ip:${ip}`,
  verifyIp: (ip: string) => `reset-verify:ip:${ip}`,
};

export const UNIFORM_SENT = "إن كان الحساب موجوداً وله جوال مسجَّل، أرسلنا إليه رمز تحقق صالحاً 10 دقائق.";
export const RECOVERY_UNAVAILABLE = "استعادة كلمة المرور غير متاحة حالياً. اطلب من مدير المنشأة تعيين كلمة مرور مؤقتة لك.";
export const WRONG_CODE = "الرمز غير صحيح أو انتهت صلاحيته. اطلب رمزاً جديداً.";

type Purpose = "password_reset" | "phone_verify";
const codeMac = (id: string, code: string) => createHmac("sha256", secret("session")).update(`otp:${id}:${code}`).digest("hex");
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/** رمز جديد للمستخدم (يُبطل السابق لنفس الغرض) ويُرسل إلى phone. المنشأة المربوطة = منشأة المستخدم */
async function issueCode(tenantId: string, userId: string, purpose: Purpose, phone: string, text: (code: string) => string, now: Date) {
  const n = notifier();
  if (!n) return;
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await unbound.query(`update verification_codes set used_at = $4 where tenant_id = $1 and user_id = $2 and purpose = $3 and used_at is null`,
    [tenantId, userId, purpose, now]);
  const id = (await unbound.query(`insert into verification_codes (tenant_id, user_id, purpose, code_hash, expires_at, created_at)
      values ($1, $2, $3, 'pending', $4, $5) returning id`, [tenantId, userId, purpose, new Date(now.getTime() + CODE_TTL_MS), now])).rows[0].id as string;
  await unbound.query(`update verification_codes set code_hash = $2 where id = $1`, [id, codeMac(id, code)]);
  await n.sendSms({ to: phone, text: text(code) });
}

/** يتحقق من رمز المستخدم ويستهلكه إن صح. الخطأ يزيد المحاولات، والخامسة تُبطله */
async function consumeCode(tenantId: string, userId: string, purpose: Purpose, code: string, now: Date): Promise<boolean> {
  const row = (await unbound.query(`select id, code_hash, attempts, expires_at from verification_codes
      where tenant_id = $1 and user_id = $2 and purpose = $3 and used_at is null order by created_at desc limit 1`, [tenantId, userId, purpose])).rows[0];
  if (!row || new Date(row.expires_at) <= now || row.attempts >= MAX_CODE_ATTEMPTS) return false;
  if (!/^\d{6}$/.test(code) || !same(codeMac(row.id, code), row.code_hash)) {
    await unbound.query(`update verification_codes set attempts = attempts + 1, used_at = case when attempts + 1 >= $2 then $3::timestamptz end where id = $1`,
      [row.id, MAX_CODE_ATTEMPTS, now]);
    return false;
  }
  const used = await unbound.query(`update verification_codes set used_at = $2 where id = $1 and used_at is null`, [row.id, now]);
  return used.rowCount === 1;                       // طلبان متزامنان بالرمز نفسه: يمر واحد
}

async function resolveTenant(companyCode: string | null | undefined): Promise<string | null> {
  const typed = (companyCode ?? "").trim();
  return typed ? activeTenantBySlug(normalizeCompanyCode(typed)) : soleTenantId();
}

export type RecoveryRequestResult = { ok: true; message: string } | { ok: false; status: 429 | 503; error: string; retryAfterSec?: number };

/** الخطوة الأولى: رمز إلى جوال الحساب. الرد واحد مهما كانت المنشأة أو الحساب */
export async function requestPasswordReset(i: { companyCode?: string | null; identifier: string; ip: string | null; now?: Date }): Promise<RecoveryRequestResult> {
  const now = i.now ?? new Date();
  if (!notifier()) return { ok: false, status: 503, error: RECOVERY_UNAVAILABLE };
  const ipBuckets: Bucket[] = i.ip ? [{ key: recoveryKey.ip(i.ip), policy: RESET_REQUEST_IP_POLICY }] : [];
  const blocked = await checkThrottle(ipBuckets.map((b) => b.key), now);
  if (blocked) return { ok: false, status: 429, error: throttledMessage(blocked.retryAfterSec), retryAfterSec: blocked.retryAfterSec };
  await recordFailure(ipBuckets, now);

  const tenantId = await resolveTenant(i.companyCode);
  if (tenantId) await withTenant(tenantId, async () => {
    const u = await findAccount(i.identifier);
    if (!u || !u.active || !u.phone) return;
    const acct: Bucket = { key: recoveryKey.account(tenantId, u.id), policy: RESET_REQUEST_ACCOUNT_POLICY };
    if (await checkThrottle([acct.key], now)) return;          // كثرة الطلبات لحساب واحد: لا رسالة، والرد نفسه
    await recordFailure([acct], now);
    await issueCode(tenantId, u.id, "password_reset", u.phone,
      (c) => `رمز استعادة كلمة المرور: ${c}\nصالح 10 دقائق. لا تشاركه مع أحد.`, now);
    await audit({ id: u.id, username: u.username }, "password.reset_requested", u.username, `ip=${i.ip ?? "unknown"}`);
  });
  return { ok: true, message: UNIFORM_SENT };
}

export type ResetResult = { ok: true } | { ok: false; status: 400 | 429 | 503; error: string; retryAfterSec?: number };

/** الخطوة الثانية: الرمز + كلمة مرور جديدة. النجاح يُنهي كل جلسات الحساب ويفك قفل دخوله ويمحو «كلمة المرور المؤقتة» */
export async function resetPassword(i: { companyCode?: string | null; identifier: string; code: string; password: string; ip: string | null; now?: Date }): Promise<ResetResult> {
  const now = i.now ?? new Date();
  if (!notifier()) return { ok: false, status: 503, error: RECOVERY_UNAVAILABLE };
  const ipBuckets: Bucket[] = i.ip ? [{ key: recoveryKey.verifyIp(i.ip), policy: RESET_VERIFY_IP_POLICY }] : [];
  const blocked = await checkThrottle(ipBuckets.map((b) => b.key), now);
  if (blocked) return { ok: false, status: 429, error: throttledMessage(blocked.retryAfterSec), retryAfterSec: blocked.retryAfterSec };
  try { checkPasswordStrength(i.password); } catch (e) { return { ok: false, status: 400, error: (e as Error).message }; }

  const tenantId = await resolveTenant(i.companyCode);
  const done = tenantId ? await withTenant(tenantId, async () => {
    const u = await findAccount(i.identifier);
    if (!u || !u.active || !(await consumeCode(tenantId, u.id, "password_reset", i.code.trim(), now))) return false;
    await db.query(`update users set password_hash = $2, must_change_password = false where id = $1`, [u.id, await hashPassword(i.password)]);
    await destroyUserSessions(u.id);
    await clearLoginThrottle(u.username);
    await audit({ id: u.id, username: u.username }, "password.reset", u.username, `ip=${i.ip ?? "unknown"}`);
    return true;
  }) : false;
  if (!done) { await recordFailure(ipBuckets, now); return { ok: false, status: 400, error: WRONG_CODE }; }
  return { ok: true };
}

/* ---------------- توثيق جوال مالك المنشأة (tenants.verified_at) ---------------- */

/** هل تحتاج المنشأة المربوطة توثيقاً (سُجّلت ذاتياً ولم تُوثَّق، وقناة الإرسال متاحة) */
export async function needsPhoneVerification(): Promise<boolean> {
  if (!notifier()) return false;
  const t = (await db.query(`select created_via, verified_at from tenants where id = current_tenant_id()`)).rows[0];
  return !!t && t.created_via === "signup" && !t.verified_at;
}
/** يرسل رمزاً إلى جوال المدير الحالي (المسار: مدير المنشأة فقط) */
export async function requestPhoneVerification(me: { id: string; username: string }, now = new Date()): Promise<{ ok: true; to: string } | { ok: false; status: 400 | 429 | 503; error: string }> {
  if (!notifier()) return { ok: false, status: 503, error: "التوثيق غير متاح حالياً" };
  const u = (await db.query(`select phone, tenant_id from users where id = $1`, [me.id])).rows[0];
  if (!u?.phone) return { ok: false, status: 400, error: "أضف رقم جوالك من «الإدارة» أولاً" };
  const acct: Bucket = { key: recoveryKey.account(u.tenant_id, me.id), policy: RESET_REQUEST_ACCOUNT_POLICY };
  const blocked = await checkThrottle([acct.key], now);
  if (blocked) return { ok: false, status: 429, error: throttledMessage(blocked.retryAfterSec) };
  await recordFailure([acct], now);
  await issueCode(u.tenant_id, me.id, "phone_verify", u.phone, (c) => `رمز توثيق جوال المنشأة: ${c}\nصالح 10 دقائق.`, now);
  return { ok: true, to: u.phone.replace(/^(\d{3})\d+(\d{2})$/, "$1*****$2") };
}
/** يتحقق من الرمز ويوثّق المنشأة (mark_tenant_verified) */
export async function confirmPhoneVerification(me: { id: string; username: string }, code: string, now = new Date()): Promise<boolean> {
  const tenantId = (await db.query(`select tenant_id from users where id = $1`, [me.id])).rows[0]?.tenant_id as string | undefined;
  if (!tenantId || !(await consumeCode(tenantId, me.id, "phone_verify", code.trim(), now))) return false;
  await db.query(`select mark_tenant_verified()`);
  await audit(me, "tenant.verified", me.username);
  return true;
}
