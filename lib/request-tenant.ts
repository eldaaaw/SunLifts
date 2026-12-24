import { cache } from "react";
import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { unbound } from "./db";
import { COOKIE_NAME, isInternal, verifySigned } from "./session-cookie";

/**
 * مستأجر الطلب الحالي (مرة واحدة لكل طلب عبر React cache):
 *  1. جلسة المستخدم: الكوكي الموقَّع => sessions.tenant_id (جدول عام، بلا RLS).
 *  2. مولّد PDF (Puppeteer): الترويسة x-tenant-id، مقبولة فقط مع المفتاح الداخلي الصحيح (lib/pdf.ts يرسلهما لأصل التطبيق وحده).
 * خارج طلب (سكربت أو اختبار) أو بلا أيهما: null، فيرفض lib/db.ts الاستعلام. الروابط العامة تربط مستأجرها بـ withTenant.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export const requestTenantId = cache(async (): Promise<string | null> => {
  let jar: Awaited<ReturnType<typeof cookies>>, hdrs: Awaited<ReturnType<typeof headers>>;
  try { [jar, hdrs] = await Promise.all([cookies(), headers()]); } catch { return null; }   // ليس داخل طلب
  const sid = await verifySigned(jar.get(COOKIE_NAME)?.value);
  if (sid) {
    const r = (await unbound.query(`select tenant_id from sessions where token_hash = $1 and expires_at > now()`, [sha(sid)])).rows[0];
    if (r) return r.tenant_id as string;
  }
  if (await isInternal(hdrs.get("x-internal-key"))) {
    const t = hdrs.get("x-tenant-id");
    if (t && UUID.test(t)) return t;
  }
  return null;
});
