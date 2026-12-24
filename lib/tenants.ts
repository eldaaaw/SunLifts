import { unbound, withTenant } from "./db";
import { normalizeCompanyCode } from "./company-code";

/**
 * البحث عن المستأجر قبل ربطه (دوال SECURITY DEFINER ضيقة في القاعدة، ترحيل 002): لا وصول آخر لجدول tenants قبل الدخول.
 */
export type TenantRef = { id: string; name: string; status: string };

/** المستأجر برمز المنشأة (slug)، أو null */
export async function tenantBySlug(slug: string | null | undefined): Promise<TenantRef | null> {
  const s = normalizeCompanyCode(slug);
  if (!s) return null;
  return ((await unbound.query(`select id, name, status from tenant_by_slug($1)`, [s])).rows[0] as TenantRef | undefined) ?? null;
}
/** المستأجر الوحيد النشط (تثبيت بمنشأة واحدة)، أو null إن تعدد */
export async function soleTenantId(): Promise<string | null> {
  return ((await unbound.query(`select sole_tenant_id() as id`)).rows[0]?.id as string | null) ?? null;
}
/** كل المستأجرين النشطين (للمهام الدورية) */
export async function activeTenantIds(): Promise<string[]> {
  return (await unbound.query(`select id from active_tenant_ids() as id`)).rows.map((r) => r.id as string);
}
/** ينفّذ fn لكل مستأجر نشط في سياقه، واحداً بعد الآخر */
export async function forEachTenant<T>(fn: (tenantId: string) => Promise<T>): Promise<{ tenantId: string; result: T }[]> {
  const out: { tenantId: string; result: T }[] = [];
  for (const t of await activeTenantIds()) out.push({ tenantId: t, result: await withTenant(t, () => fn(t)) });
  return out;
}
