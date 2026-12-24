import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { secret } from "./secrets";

/**
 * كوكي «جهاز معروف» (نمط device cookie من OWASP): يُصدر بعد كل دخول ناجح، ويربط معرّفاً عشوائياً للجهاز بالمستخدم.
 * من يحمله لمستخدمه تُحسب محاولاته في حدّ خاص بجهازه، فلا يوقفه قفل الحساب الذي يسببه مهاجم يخمّن كلمة مروره
 * من مكان آخر (lib/login-attempt.ts). موقَّع بـ SESSION_SECRET ببادئة "device:" تفصله عن كوكي الجلسة ("session:").
 * المسار /api/auth/login فقط: لا يُرسَل المتصفح هذا الكوكي إلى أي مسار آخر.
 */
export const DEVICE_COOKIE = "elev_device";
export const DEVICE_COOKIE_MAX_AGE = 180 * 86400;
export const deviceCookieOptions = (secure: boolean) =>
  ({ httpOnly: true, sameSite: "lax", secure, path: "/api/auth/login", maxAge: DEVICE_COOKIE_MAX_AGE }) as const;

const FORMAT = /^([0-9a-f]{32})\.([0-9a-f-]{36})\.([0-9a-f]{64})$/;
const mac = (deviceId: string, userId: string) => createHmac("sha256", secret("session")).update(`device:${deviceId}:${userId}`).digest("hex");

export function issueDeviceCookie(userId: string): { value: string; deviceId: string } {
  const deviceId = randomBytes(16).toString("hex");
  return { value: `${deviceId}.${userId}.${mac(deviceId, userId)}`, deviceId };
}

/** معرّف الجهاز إن كان الكوكي سليم التوقيع ولهذا المستخدم نفسه، وإلا null */
export function verifyDeviceCookie(value: string | undefined | null, userId: string | undefined | null): string | null {
  if (!value || !userId) return null;
  const m = FORMAT.exec(value);
  if (!m || m[2] !== userId) return null;
  const a = Buffer.from(mac(m[1], userId)), b = Buffer.from(m[3]);
  return a.length === b.length && timingSafeEqual(a, b) ? m[1] : null;
}
