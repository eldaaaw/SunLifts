import { pool } from "./db";
import { audit, ensureBootstrapAdmin, verifyPassword } from "./auth";
import { issueDeviceCookie, verifyDeviceCookie } from "./device-cookie";
import {
  ACCOUNT_POLICY, IP_POLICY, checkThrottle, pruneThrottle, recordFailure, recordSuccess, throttleKey, throttledMessage,
  type Bucket, type FailureResult,
} from "./login-throttle";

/** لتساوي زمن الرد سواء وُجد المستخدم أم لا */
const DUMMY = "scrypt$00000000000000000000000000000000$" + "0".repeat(128);
export const WRONG_CREDENTIALS = "اسم المستخدم أو كلمة المرور غير صحيحة";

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

/**
 * محاولة دخول كاملة بلا اعتماد على الطلب (يستدعيها مسار الدخول، وتُختبر وحدها):
 *  1) الجهاز المعروف لهذا المستخدم يُحسب في دلو جهازه وحده؛ وإلا دلو الحساب + دلو العنوان (إن عُرف عنوان موثوق).
 *  2) إن كان أي دلو مقفلاً: 429 قبل فحص كلمة المرور (لا كشف لصحتها)، ولا تُحسب المحاولة.
 *  3) الخطأ يُحسب في الدلاء نفسها؛ اسم المستخدم غير الموجود يُعامل كالموجود تماماً (لا كشف لوجود الحسابات).
 *  4) النجاح يمسح الدلو الذي استُعمل فقط، ويعيد كوكي الجهاز (نفسه إن كان معروفاً، وإلا جديداً).
 */
export async function attemptLogin(input: {
  username: string; password: string; ip: string | null; deviceCookie?: string | null; now?: Date;
}): Promise<LoginResult> {
  const now = input.now ?? new Date();
  const username = input.username.trim();
  await ensureBootstrapAdmin();
  const u = (await pool.query<{ id: string; username: string; password_hash: string; active: boolean }>(
    `select id, username, password_hash, active from users where lower(username) = lower($1)`, [username])).rows[0];

  const deviceId = verifyDeviceCookie(input.deviceCookie, u?.id);
  const buckets: Bucket[] = deviceId
    ? [{ key: throttleKey.device(deviceId, u!.id), policy: ACCOUNT_POLICY }]
    : [{ key: throttleKey.account(username), policy: ACCOUNT_POLICY }, ...(input.ip ? [{ key: throttleKey.ip(input.ip), policy: IP_POLICY }] : [])];

  const blocked = await checkThrottle(buckets.map((b) => b.key), now);
  if (blocked) return { ok: false, status: 429, error: throttledMessage(blocked.retryAfterSec), retryAfterSec: blocked.retryAfterSec };

  const ok = await verifyPassword(input.password, u?.password_hash ?? DUMMY);
  if (!u || !u.active || !ok) {
    const results = await recordFailure(buckets, now);
    await audit({ username }, "login.failed", username, `${ipText(input.ip)}${deviceId ? " device=known" : ""}`);
    await auditBlocks({ username }, "login.throttled", username, input.ip, results);
    return { ok: false, status: 401, error: WRONG_CREDENTIALS };
  }

  await recordSuccess([buckets[0].key]);          // دلو الجهاز أو الحساب، لا دلو العنوان المشترك
  await pruneThrottle(now);
  return { ok: true, user: { id: u.id, username: u.username }, deviceCookie: deviceId ? input.deviceCookie! : issueDeviceCookie(u.id).value };
}
