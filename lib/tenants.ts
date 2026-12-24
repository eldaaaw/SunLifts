import { unbound, withTenant } from "./db";
import { normalizeCompanyCode } from "./company-code";
import { verifyShare } from "./share";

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
/** المستأجر برمز المنشأة إن كان نشطاً فقط (المداخل العامة: الشعار في صفحة الدخول)، أو null */
export async function activeTenantBySlug(slug: string | null | undefined): Promise<string | null> {
  const t = await tenantBySlug(slug);
  return t?.status === "active" ? t.id : null;
}
/** حالة المنشأة الآن (tenant_status، ترحيل 005)؛ لا تُخزَّن، فالإيقاف يسري في الطلب التالي */
export async function isActiveTenant(id: string): Promise<boolean> {
  return ((await unbound.query(`select tenant_status($1::uuid) as s`, [id])).rows[0]?.s as string | null) === "active";
}
/** رابط مشاركة (/s/…) سليم وغير منتهٍ ومنشأته نشطة، وإلا null (فيُرد 404 كالرابط غير الصالح) */
export async function activeShareLink(token: string): Promise<{ tenantId: string; docId: string } | null> {
  const link = verifyShare(token);
  return link && (await isActiveTenant(link.tenantId)) ? link : null;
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
