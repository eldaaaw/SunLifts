import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "crypto";
import { activeTenantOrThrow, db, requireTenantId, TenantSuspendedError, unbound, withTenant } from "./db";
import { resolveRequestTenant } from "./request-tenant";
import { HttpError } from "./errors";
import { COOKIE_NAME, SESSION_COOKIE_MAX_AGE, signSid, verifySigned } from "./session-cookie";
import { can, type Perm, type SessionUser } from "./permissions";
import { clientIp } from "./client-ip";
import { ACCOUNT_POLICY, checkThrottle, recordFailure, recordSuccess, throttleKey, throttledMessage } from "./login-throttle";

import { verifyPassword } from "./password";
/* كلمات المرور في lib/password.ts (يستعملها سكربت إنشاء المنشأة خارج Next أيضاً) */
export { checkPasswordStrength, hashPassword, verifyPassword } from "./password";

const SESSION_DAYS = 7;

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
/** يُنهي جلسات المستخدم في منشأته، عدا جلسة واحدة إن طُلب إبقاؤها (من يغيّر كلمة مروره يبقى داخلاً) */
export async function destroyUserSessions(userId: string, exceptTokenHash?: string) {
  await unbound.query(`delete from sessions where user_id = $1 and tenant_id = $2 and ($3::text is null or token_hash <> $3)`,
    [userId, await requireTenantId(), exceptTokenHash ?? null]);
}
/** بصمة جلسة الكوكي (token_hash)، أو null */
export async function sessionHash(cookieValue: string | undefined | null): Promise<string | null> {
  const sid = await verifySigned(cookieValue);
  return sid ? sha(sid) : null;
}

/**
 * مستخدم الكوكي (بلا Next، يُختبر وحده). null = غير مسجَّل أو انتهت الجلسة أو الحساب موقوف.
 * منشأة الجلسة موقوفة => TenantSuspendedError (403 في المسارات، /suspended في الصفحات): تُفحص في كل طلب، بلا تخزين.
 */
export async function userFromCookie(cookieValue: string | undefined | null): Promise<SessionUser | null> {
  const sid = await verifySigned(cookieValue);
  if (!sid) return null;
  const t = await resolveRequestTenant({ cookie: cookieValue });
  if (!t) return null;                                                     // الجلسة انتهت أو حُذفت
  return withTenant(activeTenantOrThrow(t), async () => {
    const { rows } = await db.query(
      `select u.id, u.username, u.display_name, u.role_id, r.name as role_name, r.is_admin, r.permissions, s.last_seen_at, u.must_change_password
         from sessions s join users u on u.id = s.user_id join roles r on r.id = u.role_id
        where s.token_hash = $1 and s.expires_at > now() and u.active`, [sha(sid)]);
    const r = rows[0];
    if (!r) return null;
    if (Date.now() - new Date(r.last_seen_at).getTime() > 300_000)        // تمديد الجلسة عند النشاط، مرة كل 5 دقائق كحد أقصى (ومنه «متصل الآن» في فريق العمل)
      await unbound.query(`update sessions set last_seen_at = now(), expires_at = now() + ($2 || ' days')::interval where token_hash = $1`, [sha(sid), String(SESSION_DAYS)]);
    return { id: r.id, username: r.username, displayName: r.display_name, roleId: r.role_id, roleName: r.role_name, isAdmin: r.is_admin, permissions: r.permissions ?? [],
      mustChangePassword: !!r.must_change_password };
  });
}
/** المستخدم الحالي من كوكي الطلب (مرة واحدة لكل طلب) */
export const currentUser = cache(async (): Promise<SessionUser | null> => userFromCookie((await cookies()).get(COOKIE_NAME)?.value));
/** للصفحات التي تقرأ المستخدم بلا pageGuard (/ و/login): منشأة موقوفة => /suspended بدل خطأ */
export async function currentUserForPage(): Promise<SessionUser | null> {
  try { return await currentUser(); } catch (e) { if (e instanceof TenantSuspendedError) redirect("/suspended"); throw e; }
}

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

/**
 * للصفحات: بلا جلسة => /login، ومنشأة موقوفة => /suspended، وكلمة مرور مؤقتة => /change-password، وبلا صلاحية => /no-access.
 * صفحات /change-password و/suspended و/login و/forgot لا تستدعيه (تقرأ المستخدم بنفسها)، فلا حلقة تحويل.
 */
export async function pageGuard(...perms: Perm[]): Promise<SessionUser> {
  const u = await currentUserForPage();
  if (!u) redirect("/login");
  if (u.mustChangePassword) redirect("/change-password");
  if (perms.length && !perms.some((p) => can(u, p))) redirect("/no-access");
  return u;
}

/**
 * لـ generateMetadata: يعمل بالتوازي مع الصفحة لا بعد pageGuard، فلا يقرأ بيانات (اسم عميل، رقم وثيقة) إلا لمن ستعرضها
 * له الصفحة نفسها: مسجَّل، منشأته نشطة، بلا كلمة مرور مؤقتة، ويملك إحدى الصلاحيات. وإلا null (عنوان عام بلا بيانات).
 */
export async function metadataUser(...perms: Perm[]): Promise<SessionUser | null> {
  const u = await currentUser().catch(() => null);
  if (!u || u.mustChangePassword) return null;
  return !perms.length || perms.some((p) => can(u, p)) ? u : null;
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
