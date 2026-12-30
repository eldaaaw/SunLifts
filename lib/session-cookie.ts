// توقيع كوكي الجلسة بـ HMAC عبر Web Crypto (يعمل في middleware.ts وفي الخادم). يسمح لـ proxy برفض الطلبات
// بلا جلسة قبل الوصول إلى الصفحات، أما صلاحية الجلسة نفسها (لم تُلغَ، المستخدم فعّال) فتُفحص من القاعدة في lib/auth.ts.
// الأسرار من lib/secrets.ts: الجلسة بـ SESSION_SECRET، والمفتاح الداخلي بـ RENDER_SECRET.
import { secret } from "./secrets";

export const COOKIE_NAME = "elev_session";
/** عمر الكوكي في المتصفح (الجلسة نفسها في القاعدة 7 أيام تتجدد مع النشاط، lib/auth.ts) */
export const SESSION_COOKIE_MAX_AGE = 30 * 86400;
/** خصائص كوكي الجلسة (تسجيل الدخول) */
export const sessionCookieOptions = (secure: boolean) =>
  ({ httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: SESSION_COOKIE_MAX_AGE }) as const;

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function hmac(key: string, label: string, msg: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(`${label}:${msg}`)));
}
function eq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export async function signSid(sid: string) { return `${sid}.${await hmac(secret("session"), "session", sid)}`; }

/** يعيد معرّف الجلسة إن كان توقيعه بـ SESSION_SECRET سليماً، وإلا null */
export async function verifySigned(value: string | undefined | null): Promise<string | null> {
  if (!value) return null;
  const i = value.lastIndexOf(".");
  if (i < 1) return null;
  const sid = value.slice(0, i), mac = value.slice(i + 1);
  return eq(await hmac(secret("session"), "session", sid), mac) ? sid : null;
}

/**
 * كوكي بوابة العملاء: اسم آخر وتوقيع بوسم آخر («portal:»)، ومساره /portal وحده فلا يرسله المتصفح إلى مسارات الموظفين.
 * قيمة أحد الكوكيين لا تصلح في الآخر. المعرّف: «المنشأة.عشوائي» (lib/portal-auth.ts).
 */
export const PORTAL_COOKIE = "elev_portal";
export const portalCookieOptions = (secure: boolean) =>
  ({ httpOnly: true, sameSite: "lax", secure, path: "/portal", maxAge: SESSION_COOKIE_MAX_AGE }) as const;
export async function signPortalSid(sid: string) { return `${sid}.${await hmac(secret("session"), "portal", sid)}`; }
export async function verifyPortalSigned(value: string | undefined | null): Promise<string | null> {
  const i = value?.lastIndexOf(".") ?? -1;
  if (!value || i < 1) return null;
  const sid = value.slice(0, i);
  return eq(await hmac(secret("session"), "portal", sid), value.slice(i + 1)) ? sid : null;
}

/** مفتاح داخلي يرسله Puppeteer (يفتح التطبيق من داخل الحاوية) ليتجاوز تسجيل الدخول. يُولَّد ويُتحقق منه في العملية نفسها */
export const internalKey = () => hmac(secret("render"), "internal", "print");
export async function isInternal(v: string | null) { return !!v && eq(v, await internalKey()); }
