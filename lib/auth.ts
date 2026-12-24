import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { db, requireTenantId, unbound } from "./db";
import { HttpError } from "./errors";
import { COOKIE_NAME, SESSION_COOKIE_MAX_AGE, signSid, verifySigned } from "./session-cookie";
import { can, type Perm, type SessionUser } from "./permissions";
import { clientIp } from "./client-ip";
import { ACCOUNT_POLICY, checkThrottle, recordFailure, recordSuccess, throttleKey, throttledMessage } from "./login-throttle";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const SESSION_DAYS = 7;

/* ---------------- كلمات المرور ---------------- */
export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${h.toString("hex")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, saltHex, hashHex] = stored.split("$");
  if (alg !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const got = await scrypt(pw, Buffer.from(saltHex, "hex"), expected.length);
  return got.length === expected.length && timingSafeEqual(got, expected);
}
export function checkPasswordStrength(pw: string) {
  if (pw.length < 8) throw new HttpError(400, "كلمة المرور 8 أحرف على الأقل");
  if (pw.length > 200) throw new HttpError(400, "كلمة المرور طويلة جداً");
}

/* ---------------- الجلسات ---------------- */
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** جلسة للمستخدم في المستأجر المربوط حالياً (الدخول يربطه)؛ الجلسة تحدد مستأجر كل طلب لاحق (lib/request-tenant.ts) */
export async function createSession(userId: string): Promise<{ cookieValue: string; maxAge: number }> {
  const sid = randomBytes(32).toString("hex");
  await unbound.query(
    `insert into sessions (token_hash, user_id, tenant_id, expires_at) values ($1, $2, $3, now() + ($4 || ' days')::interval)`,
    [sha(sid), userId, await requireTenantId(), String(SESSION_DAYS)]);
  await unbound.query(`delete from sessions where expires_at < now()`);
  return { cookieValue: await signSid(sid), maxAge: SESSION_COOKIE_MAX_AGE };
}
export async function destroySession(cookieValue: string | undefined) {
  const sid = await verifySigned(cookieValue);
  if (sid) await unbound.query(`delete from sessions where token_hash = $1`, [sha(sid)]);
}
export async function destroyUserSessions(userId: string) { await unbound.query(`delete from sessions where user_id = $1 and tenant_id = $2`, [userId, await requireTenantId()]); }

/** المستخدم الحالي من الكوكي (مرة واحدة لكل طلب). null = غير مسجَّل أو انتهت الجلسة أو الحساب موقوف */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const sid = await verifySigned((await cookies()).get(COOKIE_NAME)?.value);
  if (!sid) return null;
  const { rows } = await db.query(
    `select u.id, u.username, u.display_name, u.role_id, r.name as role_name, r.is_admin, r.permissions, s.last_seen_at
       from sessions s join users u on u.id = s.user_id join roles r on r.id = u.role_id
      where s.token_hash = $1 and s.expires_at > now() and u.active`, [sha(sid)]);
  const r = rows[0];
  if (!r) return null;
  if (Date.now() - new Date(r.last_seen_at).getTime() > 300_000)        // تمديد الجلسة عند النشاط، مرة كل 5 دقائق كحد أقصى (ومنه «متصل الآن» في فريق العمل)
    await db.query(`update sessions set last_seen_at = now(), expires_at = now() + ($2 || ' days')::interval where token_hash = $1`, [sha(sid), String(SESSION_DAYS)]);
  return { id: r.id, username: r.username, displayName: r.display_name, roleId: r.role_id, roleName: r.role_name, isAdmin: r.is_admin, permissions: r.permissions ?? [] };
});

/** للمسارات (API): يرمي 401/403 فيحوّلهما handleError إلى استجابة JSON */
export async function requireUser(): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) throw new HttpError(401, "انتهت الجلسة. سجّل الدخول من جديد.");
  return u;
}
export async function requirePerm(...perms: Perm[]): Promise<SessionUser> {
  const u = await requireUser();
  if (!perms.some((p) => can(u, p))) throw new HttpError(403, "ليست لديك صلاحية لهذا الإجراء");
  return u;
}

/** للصفحات: بلا جلسة => /login، وبلا صلاحية => /no-access */
export async function pageGuard(...perms: Perm[]): Promise<SessionUser> {
  const u = await currentUser();
  if (!u) redirect("/login");
  if (perms.length && !perms.some((p) => can(u, p))) redirect("/no-access");
  return u;
}

/* ---------------- سجل العمليات ---------------- */
export async function audit(u: { id?: string; username?: string } | null, action: string, target?: string, detail?: string) {
  try {
    await db.query(`insert into audit_log (user_id, username, action, target, detail) values ($1,$2,$3,$4,$5)`,
      [u?.id ?? null, u?.username ?? null, action, target ?? null, detail?.slice(0, 500) ?? null]);
  } catch (e) { console.error("audit failed", e); }
}

/* ---------------- تأكيد الإجراءات الخطرة بكلمة المرور ---------------- */
// حماية الدخول نفسه في lib/login-attempt.ts. هنا دلو لكل مستخدم (confirm:<المعرّف>) في Postgres (lib/login-throttle.ts):
// الطلب مسجَّل الدخول أصلاً، فالعنوان لا يدخل في القفل ويُسجَّل للمراجعة فقط.
export const WRONG_CONFIRM_PASSWORD = "الرقم السري غير صحيح";

/** القلب القابل للاختبار: يرمي HttpError (429 / 401) إن لم يتأكد */
export async function confirmPasswordAttempt(me: SessionUser, password: string, action: string, ctx: { ip: string | null; now?: Date }): Promise<void> {
  const now = ctx.now ?? new Date();
  const ip = `ip=${ctx.ip ?? "unknown"}`;
  const bucket = { key: throttleKey.confirm(me.id), policy: ACCOUNT_POLICY };
  const blocked = await checkThrottle([bucket.key], now);
  if (blocked) throw new HttpError(429, throttledMessage(blocked.retryAfterSec));
  const row = (await db.query(`select password_hash from users where id = $1`, [me.id])).rows[0];
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    const [r] = await recordFailure([bucket], now);
    await audit(me, "confirm.failed", action, ip);
    if (r?.newlyBlocked && r.blockedUntil) await audit(me, "confirm.throttled", action, `${ip} failures=${r.failures} until=${r.blockedUntil.toISOString()}`);
    throw new HttpError(401, WRONG_CONFIRM_PASSWORD);
  }
  await recordSuccess([bucket.key]);
  await audit(me, "confirm", action, ip);
}
/**
 * تأكيد إجراء خطِر بكلمة مرور المستخدم الحالية (من يملك صلاحية الإجراء). يُسجَّل نجاحه وفشله في سجل العمليات.
 * يرمي HttpError (429 / 401) إن لم يتأكد.
 */
export async function confirmOwnPassword(me: SessionUser, password: string, action: string): Promise<void> {
  await confirmPasswordAttempt(me, password, action, { ip: await clientIp() });
}
/** مثل confirmOwnPassword لكن للمدير فقط (403 لغيره) */
export async function confirmAdminPassword(me: SessionUser, password: string, action: string): Promise<void> {
  if (!me.isAdmin) throw new HttpError(403, "هذا الإجراء يتطلب صلاحيات المدير");
  await confirmOwnPassword(me, password, action);
}

/** أول تشغيل: لا مستخدمين => يُنشأ المدير من BASIC_AUTH_USER / BASIC_AUTH_PASSWORD الموجودتين في .env (ثم يُدار من صفحة الإدارة) */
export async function ensureBootstrapAdmin() {
  const n = Number((await db.query(`select count(*) n from users`)).rows[0].n);
  if (n > 0) return;
  const user = process.env.BASIC_AUTH_USER, pass = process.env.BASIC_AUTH_PASSWORD;
  if (!user || !pass) return;
  const role = (await db.query(`select id from roles where is_admin limit 1`)).rows[0];
  if (!role) return;
  await db.query(
    `insert into users (username, display_name, password_hash, role_id) values ($1, $2, $3, $4) on conflict do nothing`,
    [user.trim(), "المدير", await hashPassword(pass), role.id]);
}

/** إجراء على وثيقة: عرض، إنشاء (ونسخ)، تعديل (وحذف المسودة)، اعتماد، تصدير PDF */
export type DocMode = "view" | "create" | "edit" | "approve" | "export";
/** صلاحية وثيقة حسب نوعها: عقد => contracts.<mode>، وعرض سعر => quotes.<mode> */
export async function requireDoc(id: string, mode: DocMode): Promise<SessionUser> {
  const me = await requireUser();
  const r = /^[0-9a-f-]{36}$/i.test(id) ? (await db.query(`select doc_type from documents where id = $1`, [id])).rows[0] : null;
  if (!r) throw new HttpError(404, "الوثيقة غير موجودة");
  return requirePerm(`${r.doc_type}s.${mode}` as Perm);
}
export const docPerm = (docType: string, mode: DocMode): Perm => `${docType === "contract" ? "contracts" : "quotes"}.${mode}` as Perm;
