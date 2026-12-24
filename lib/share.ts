import { createHmac, timingSafeEqual } from "crypto";
import { secret } from "./secrets";

// رابط مشاركة مؤقت لنسخة العميل من عقد/عرض سعر: وثيقة معتمدة + تاريخ انتهاء + توقيع HMAC (لا يُخزَّن في القاعدة).
// يفتح الملف بلا تسجيل دخول لمن معه الرابط فقط، ولا يكشف أي شيء آخر من النظام.
// السرّ LINK_SECRET (lib/secrets.ts)، وحده للروابط الخارجية: تبديله يُبطل روابط المشاركة فقط.
export const SHARE_DAYS = 7;
// المستأجر داخل الحمولة الموقَّعة: الرابط يفتح وثيقة مستأجره فقط
const mac = (key: string, tenantId: string, id: string, exp: number) => createHmac("sha256", key).update(`share:${tenantId}:${id}:${exp}`).digest("hex").slice(0, 40);
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

export function signShare(tenantId: string, docId: string, now = Date.now()): { token: string; expiresAt: number } {
  const expiresAt = now + SHARE_DAYS * 86400_000;
  return { token: `${tenantId}.${docId}.${expiresAt}.${mac(secret("link"), tenantId, docId, expiresAt)}`, expiresAt };
}

/** المستأجر والوثيقة إن كان الرمز سليماً وغير منتهٍ، وإلا null */
export function verifyShare(token: string, now = Date.now()): { tenantId: string; docId: string } | null {
  const m = /^([0-9a-f-]{36})\.([0-9a-f-]{36})\.(\d{10,14})\.([0-9a-f]{40})$/i.exec(token ?? "");
  if (!m) return null;
  const exp = Number(m[3]);
  if (!Number.isFinite(exp) || exp < now) return null;
  return same(mac(secret("link"), m[1], m[2], exp), m[4]) ? { tenantId: m[1], docId: m[2] } : null;
}
