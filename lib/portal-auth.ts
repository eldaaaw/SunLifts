import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "node:crypto";
import { audit } from "./auth";
import { activeTenantOrThrow, db, requireTenantId, TenantSuspendedError, unbound, withTenant, withTx } from "./db";
import { companyBrand, tenantBrand } from "./company";
import { HttpError } from "./errors";
import { handleError } from "./http";
import { ACCOUNT_POLICY, checkThrottle, IP_POLICY, pruneThrottle, recordFailure, recordSuccess, throttledMessage, throttleKey, type Bucket } from "./login-throttle";
import { checkPasswordStrength, hashPassword, verifyPassword } from "./password";
import { saudiMobile } from "./phone";
import { SlidingWindowLimiter } from "./rate-limit";
import { PORTAL_COOKIE, signPortalSid, verifyPortalSigned } from "./session-cookie";
import { isActiveTenant, soleTenantId, tenantBySlug } from "./tenants";
import type { PortalMe } from "./portal-types";

/**
 * دخول بوابة العملاء، منفصل تماماً عن دخول الموظفين (lib/auth.ts): جدول مستخدمين وجلسات وكوكي أخرى.
 * المنشأة جزء من معرّف الجلسة الموقَّع، فتُربط صراحة (withTenant) ولا يحسمها lib/request-tenant.ts أبداً: جلسة البوابة
 * لا تعني شيئاً لأي مسار موظفين. كل طلب يعيد فحص المنشأة والجلسة والمستخدم والمنح، فالإلغاء يسري في الطلب التالي.
 */
const SESSION_DAYS = 7;
const SID = /^([0-9a-f-]{36})\.[0-9a-f]{64}$/;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const DUMMY = "scrypt$00000000000000000000000000000000$" + "0".repeat(128);
export const PORTAL_WRONG = "بيانات الدخول غير صحيحة. تحقق من رمز المنشأة ورقم الجوال وكلمة المرور.";
export const INVITE_INVALID = "رابط الدعوة غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً من شركة الصيانة.";
export const portalThrottleKey = (tenantId: string, phone: string) => `portal:${tenantId}:${phone}`;
/** اسم مستخدم البوابة في سجل العمليات (لا معرّف موظف) */
export const portalActor = (me: { name: string }) => ({ username: `بوابة: ${me.name}` });

/* ---------------- الجلسات ---------------- */
async function createPortalSession(userId: string): Promise<string> {
  const sid = `${await requireTenantId()}.${randomBytes(32).toString("hex")}`;
  await db.query(`insert into portal_sessions (token_hash, portal_user_id, expires_at) values ($1, $2, now() + ($3 || ' days')::interval)`, [sha(sid), userId, String(SESSION_DAYS)]);
  await db.query(`delete from portal_sessions where expires_at < now()`);
  return signPortalSid(sid);
}
/** صاحب الكوكي (بلا Next، يُختبر وحده). null = بلا جلسة أو أُلغي وصوله. منشأة موقوفة => TenantSuspendedError */
export async function portalFromCookie(cookie: string | undefined | null): Promise<PortalMe | null> {
  const sid = await verifyPortalSigned(cookie), tenantId = SID.exec(sid ?? "")?.[1];
  if (!sid || !tenantId) return null;
  const status = (await unbound.query(`select tenant_status($1::uuid) as s`, [tenantId])).rows[0]?.s as string | null;
  if (!status) return null;
  return withTenant(activeTenantOrThrow({ id: tenantId, status }), async () => {
    const r = (await db.query(
      `select u.id, u.client_id, u.name, u.phone, u.can_view_finance, c.name as client_name, s.last_seen_at
         from portal_sessions s join portal_users u on u.id = s.portal_user_id join clients c on c.id = u.client_id
        where s.token_hash = $1 and s.expires_at > now() and u.active and u.password_hash is not null`, [sha(sid)])).rows[0];
    if (!r) return null;
    if (Date.now() - new Date(r.last_seen_at).getTime() > 300_000)
      await db.query(`update portal_sessions set last_seen_at = now(), expires_at = now() + ($2 || ' days')::interval where token_hash = $1`, [sha(sid), String(SESSION_DAYS)]);
    return { id: r.id, tenantId, clientId: r.client_id, clientName: r.client_name, name: r.name, phone: r.phone, canViewFinance: r.can_view_finance };
  });
}
export async function destroyPortalSession(cookie: string | undefined | null): Promise<void> {
  const sid = await verifyPortalSigned(cookie), tenantId = SID.exec(sid ?? "")?.[1];
  if (sid && tenantId) await withTenant(tenantId, () => db.query(`delete from portal_sessions where token_hash = $1`, [sha(sid)]));
}
export const currentPortalUser = cache(async (): Promise<PortalMe | null> => portalFromCookie((await cookies()).get(PORTAL_COOKIE)?.value));

/** لمسارات /portal/api: جلسة بوابة سارية، والمعالج داخل منشأتها. finance: لمن أُتيحت له المستحقات */
export async function portalRoute(fn: (me: PortalMe) => Promise<Response>, opts: { finance?: boolean } = {}): Promise<Response> {
  try {
    const me = await currentPortalUser();
    if (!me) throw new HttpError(401, "انتهت الجلسة. سجّل الدخول من جديد.");
    if (opts.finance && !me.canViewFinance) throw new HttpError(403, "المستحقات غير متاحة في حسابك");
    return await withTenant(me.tenantId, () => fn(me));
  } catch (e) { return handleError(e); }
}
/** لصفحات /portal: يجلب load كل بيانات الصفحة داخل المنشأة، ثم تُرسم بلا استعلامات (الرسم خارج السياق فيُرفض أي استعلام) */
export async function portalPage<T>(load: (me: PortalMe) => Promise<T>, opts: { finance?: boolean } = {}): Promise<{ me: PortalMe; data: T }> {
  let me: PortalMe | null;
  try { me = await currentPortalUser(); } catch (e) { if (e instanceof TenantSuspendedError) redirect("/portal/login"); throw e; }
  if (!me) redirect("/portal/login");
  if (opts.finance && !me.canViewFinance) redirect("/portal");
  const user = me;
  return { me: user, data: await withTenant(user.tenantId, () => load(user)) };
}

const pdfLimiter = new SlidingWindowLimiter({ limit: 10, windowMs: 60_000, maxKeys: 5000 });
/** توليد PDF يفتح متصفحاً على الخادم: 10 في الدقيقة لكل مستخدم */
export function limitPortalPdf(me: PortalMe) { if (pdfLimiter.hit(me.id)) throw new HttpError(429, "طلبات تحميل كثيرة. انتظر دقيقة ثم أعد المحاولة."); }

/** هوية صفحات البوابة: منشأة جلسة البوابة، ولا أثر لجلسة موظف في المتصفح نفسه */
export const portalBrand = cache(async () => {
  const me = await currentPortalUser().catch(() => null);
  return me ? tenantBrand(me.tenantId) : companyBrand();
});

/* ---------------- الدخول ---------------- */
export type PortalLogin = { ok: true; cookie: string; code: string | null } | { ok: false; status: 400 | 401 | 429; error: string; retryAfterSec?: number };
/** الرد والزمن واحد لرمز منشأة خاطئ أو موقوف، وجوال غير معروف، ودعوة لم تُقبل، ووصول ملغى، وكلمة مرور خاطئة */
export async function portalLogin(i: { companyCode?: string | null; phone: string; password: string; ip: string | null; now?: Date }): Promise<PortalLogin> {
  const now = i.now ?? new Date(), typed = (i.companyCode ?? "").trim();
  let tenant: { id: string; code: string | null } | null = null;
  if (typed) {
    const t = await tenantBySlug(typed);
    if (t?.status === "active") tenant = { id: t.id, code: typed.toLowerCase() };
  } else {
    const sole = await soleTenantId();
    if (!sole) return { ok: false, status: 400, error: "أدخل رمز المنشأة" };
    tenant = { id: sole, code: null };
  }
  const phone = saudiMobile(i.phone);
  const buckets: Bucket[] = [...(tenant ? [{ key: portalThrottleKey(tenant.id, phone ?? i.phone.trim().toLowerCase().slice(0, 40)), policy: ACCOUNT_POLICY }] : []),
    ...(i.ip ? [{ key: throttleKey.ip(i.ip), policy: IP_POLICY }] : [])];
  const blocked = await checkThrottle(buckets.map((b) => b.key), now);
  if (blocked) return { ok: false, status: 429, error: throttledMessage(blocked.retryAfterSec), retryAfterSec: blocked.retryAfterSec };
  const wrong = async (): Promise<PortalLogin> => { await recordFailure(buckets, now); return { ok: false, status: 401, error: PORTAL_WRONG }; };
  if (!tenant) { await verifyPassword(i.password, DUMMY); return wrong(); }
  const t = tenant;
  return withTenant(t.id, async () => {
    const u = phone ? (await db.query(`select id, name, password_hash, active from portal_users where phone = $1`, [phone])).rows[0] : undefined;
    const ok = await verifyPassword(i.password, u?.password_hash ?? DUMMY);
    if (!u?.active || !u.password_hash || !ok) {
      await audit({ username: `بوابة: ${phone ?? "غير معروف"}` }, "portal.login.failed", u?.id, `ip=${i.ip ?? "unknown"}`);
      return wrong();
    }
    await recordSuccess([buckets[0].key]); await pruneThrottle(now);
    await db.query(`update portal_users set last_login_at = now() where id = $1`, [u.id]);
    await audit(portalActor(u), "portal.login", u.id, `ip=${i.ip ?? "unknown"}`);
    return { ok: true, cookie: await createPortalSession(u.id), code: t.code };
  });
}

/* ---------------- الدعوة ---------------- */
/** رمز الدعوة: «المنشأة.عشوائي». يُحفظ بصمته فقط */
export async function newInviteToken(): Promise<{ token: string; hash: string }> {
  const token = `${await requireTenantId()}.${randomBytes(32).toString("hex")}`;
  return { token, hash: sha(token) };
}
async function inviteTenant(token: string): Promise<string | null> {
  const id = SID.exec(token)?.[1];
  return id && (await isActiveTenant(id)) ? id : null;
}
const INVITED = `select id, name, phone from portal_users where invite_hash = $1 and invite_expires_at > now() and active`;
export async function readInvite(token: string): Promise<{ tenantId: string; name: string; phone: string } | null> {
  const tenantId = await inviteTenant(token);
  if (!tenantId) return null;
  return withTenant(tenantId, async () => {
    const u = (await db.query(INVITED, [sha(token)])).rows[0];
    return u ? { tenantId, name: u.name as string, phone: u.phone as string } : null;
  });
}
/** قبول الدعوة: كلمة مرور جديدة، والرابط لمرة واحدة، وتنتهي أي جلسات سابقة، ويدخل مباشرة */
export async function acceptInvite(token: string, password: string, ip: string | null = null): Promise<{ cookie: string; code: string }> {
  checkPasswordStrength(password);
  const tenantId = await inviteTenant(token);
  if (!tenantId || !(await readInvite(token))) throw new HttpError(404, INVITE_INVALID);   // قبل كلفة التجزئة
  return withTenant(tenantId, async () => {
    const hash = await hashPassword(password);
    const u = await withTx(async (c) => {
      const x = (await c.query(`${INVITED} for update`, [sha(token)])).rows[0];
      if (!x) throw new HttpError(404, INVITE_INVALID);
      await c.query(`update portal_users set password_hash = $2, invite_hash = null, invite_expires_at = null, accepted_at = coalesce(accepted_at, now()), last_login_at = now() where id = $1`, [x.id, hash]);
      await c.query(`delete from portal_sessions where portal_user_id = $1`, [x.id]);
      return x as { id: string; name: string; phone: string };
    });
    await recordSuccess([portalThrottleKey(tenantId, u.phone)]);
    await audit(portalActor(u), "portal.accept", u.id, `ip=${ip ?? "unknown"}`);
    return { cookie: await createPortalSession(u.id), code: (await db.query(`select slug from tenants where id = current_tenant_id()`)).rows[0].slug as string };
  });
}
