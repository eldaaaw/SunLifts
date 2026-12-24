import { cache } from "react";
import { createHash } from "node:crypto";
import { cookies, headers } from "next/headers";
import { unbound } from "./db";
import { COOKIE_NAME, isInternal, verifySigned } from "./session-cookie";

/**
 * مستأجر الطلب الحالي وحالته (مرة واحدة لكل طلب عبر React cache، فلا يُخزَّن بين الطلبات: الإيقاف يسري في الطلب التالي):
 *  1. جلسة المستخدم: الكوكي الموقَّع => session_tenant (الجلسة سارية + حالة منشأتها، ترحيل 005).
 *  2. مولّد PDF (Puppeteer): الترويسة x-tenant-id، مقبولة فقط مع المفتاح الداخلي الصحيح (lib/pdf.ts يرسلهما لأصل التطبيق وحده)،
 *     وحالتها من tenant_status.
 * خارج طلب (سكربت أو اختبار) أو بلا أيهما: null، فيرفض lib/db.ts الاستعلام. الموقوفة: يرفضها requireTenantId (403).
 * الروابط العامة تربط مستأجرها بـ withTenant بعد فحص حالته بنفسها (lib/share.ts، lib/tv-board.ts، lib/tenants.ts).
 */
export type RequestTenant = { id: string; status: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** الحسم نفسه بلا Next (يُختبر وحده): الكوكي، أو المفتاح الداخلي مع ترويسة المستأجر */
export async function resolveRequestTenant(i: { cookie?: string | null; internalKey?: string | null; tenantHeader?: string | null }): Promise<RequestTenant | null> {
  const sid = await verifySigned(i.cookie);
  if (sid) {
    const r = (await unbound.query(`select tenant_id, status from session_tenant($1)`, [sha(sid)])).rows[0];
    if (r) return { id: r.tenant_id as string, status: r.status as string };
  }
  if (await isInternal(i.internalKey ?? null)) {
    const t = i.tenantHeader;
    if (t && UUID.test(t)) {
      const status = (await unbound.query(`select tenant_status($1::uuid) as s`, [t])).rows[0]?.s as string | null;
      if (status) return { id: t, status };
    }
  }
  return null;
}

export const requestTenant = cache(async (): Promise<RequestTenant | null> => {
  let jar: Awaited<ReturnType<typeof cookies>>, hdrs: Awaited<ReturnType<typeof headers>>;
  try { [jar, hdrs] = await Promise.all([cookies(), headers()]); } catch { return null; }   // ليس داخل طلب
  return resolveRequestTenant({ cookie: jar.get(COOKIE_NAME)?.value, internalKey: hdrs.get("x-internal-key"), tenantHeader: hdrs.get("x-tenant-id") });
});
