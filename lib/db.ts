import { AsyncLocalStorage } from "node:async_hooks";
import { Pool, types, type PoolClient, type QueryResult, type QueryResultRow } from "pg";
import { HttpError } from "./errors";

// نوع date يعود كنص "2026-09-10" كما هو. الافتراضي يحوّله إلى Date بمنتصف الليل المحلي،
// فيظهر يوماً سابقاً على خادم بتوقيت الرياض عند toISOString().
types.setTypeParser(1082, (v: string) => v);

/**
 * الاتصال بالقاعدة مع عزل المستأجرين (Phase 4A):
 *  - db.query وwithTx: كل استعلام داخل معاملة تضبط app.tenant_id لها وحدها (set_config(…, true))، فلا ينتقل سياق
 *    مستأجر عبر اتصالات الـ Pool المشتركة. سياسات RLS في القاعدة تقصر الصفوف عليه (tenant_isolation).
 *  - المستأجر: withTenant(id, fn) صريحاً (المهام والسكربتات والاختبارات والروابط العامة)، وإلا من الطلب الحالي
 *    (جلسة المستخدم أو مولّد PDF بالمفتاح الداخلي، lib/request-tenant.ts). بلا أيهما: خطأ، لا استعلام بلا مستأجر.
 *  - unbound: بلا مستأجر، للجداول العامة (sessions، auth_throttle) ودوال البحث قبل معرفة المستأجر ولفحص الصحة فقط.
 *    تحت RLS المفروض (الخطوة 3) لا يرى شيئاً من جداول المستأجرين.
 */
const g = globalThis as unknown as { __pool?: Pool; __tenantAls?: AsyncLocalStorage<{ tenantId: string }> };
/**
 * SSL لقواعد البيانات المُدارة:
 *  - DATABASE_CA   : شهادة المزوّد (PEM) => تشفير + تحقق كامل (الأفضل)
 *  - DATABASE_SSL=true : تشفير بدون التحقق من الشهادة (أسهل، وكافٍ للبداية)
 * مهم: لا تضع sslmode=... في DATABASE_URL، فهي تتجاوز هذه الإعدادات.
 */
function rawPool(): Pool {
  if (g.__pool) return g.__pool;
  const ssl = process.env.DATABASE_CA
    ? { ca: process.env.DATABASE_CA, rejectUnauthorized: true }
    : process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined;
  // يُنشأ عند أول استعمال (لا عند الاستيراد)، فيُقرأ DATABASE_URL بعد ضبطه (السكربتات والاختبارات)
  return (g.__pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 10 }));
}
const als = (g.__tenantAls ??= new AsyncLocalStorage<{ tenantId: string }>());

/**
 * الحاجز الأول: لا يعمل التطبيق بدور يتجاوز RLS. عند أول استعمال يُفحص الدور المتصل في pg_roles: مشرف (SUPERUSER)
 * أو BYPASSRLS أو مالك جدول في public => كل استعلام يُرفض (وفحص الصحة يفشل). الدور الصحيح: elevator_app (ترحيل 003).
 * يُحفظ النجاح فقط؛ تعذّر الاتصال يُعاد فحصه في الاستعمال التالي.
 */
export class PrivilegedRoleError extends Error {}
let roleOk: Promise<void> | null = null;
async function assertRuntimeRole(p: Pool): Promise<void> {
  const r = (await p.query(
    `select r.rolname, r.rolsuper, r.rolbypassrls,
            exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relowner = r.oid) as owns
       from pg_roles r where r.rolname = current_user`)).rows[0];
  if (!r || r.rolsuper || r.rolbypassrls || r.owns)
    throw new PrivilegedRoleError(`Refusing to run: database role "${r?.rolname ?? "?"}" can bypass row-level security `
      + `(${[r?.rolsuper && "superuser", r?.rolbypassrls && "BYPASSRLS", r?.owns && "table owner"].filter(Boolean).join(", ")}). `
      + "Connect as the runtime role elevator_app (DATABASE_URL).");
}
async function readyPool(): Promise<Pool> {
  const p = rawPool();
  roleOk ??= assertRuntimeRole(p).catch((e) => { roleOk = null; throw e; });
  await roleOk;
  return p;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** ما يُنفَّذ عليه الاستعلام: db نفسه أو اتصال داخل معاملة */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Queryable = { query<R extends QueryResultRow = any>(text: string, values?: unknown[]): Promise<QueryResult<R>> };
/** رمز خطأ PostgreSQL (23505 تكرار، 23503 مرجع مفقود، 42P01 جدول غير موجود…) من خطأ مجهول النوع */
export const pgErrorCode = (e: unknown): string | undefined => (e as { code?: string } | null | undefined)?.code;

export class TenantUnboundError extends Error {
  constructor() { super("No tenant is bound for this database access (use withTenant or a signed-in request)"); }
}
/** منشأة الطلب موقوفة (أو غير نشطة): 403 في المسارات (handleError)، وتحويل إلى /suspended في الصفحات (pageGuard) */
export const SUSPENDED_MESSAGE = "اشتراك المنشأة موقوف. تواصل مع الدعم لإعادة تفعيله.";
export class TenantSuspendedError extends HttpError {
  constructor() { super(403, SUSPENDED_MESSAGE); }
}
/** يقبل مستأجر الطلب النشط فقط: null => غير مربوط، وغير النشط => موقوف */
export function activeTenantOrThrow(t: { id: string; status: string } | null): string {
  if (!t) throw new TenantUnboundError();
  if (t.status !== "active") throw new TenantSuspendedError();
  return t.id;
}

/**
 * ينفّذ fn ومستأجرها tenantId صريحاً (يغلب سياق الطلب). لا يفحص الحالة: للمهام والسكربتات (وأدوات المشغّل تعمل على
 * المنشأة الموقوفة أيضاً). مداخل الطلبات العامة تفحص الحالة قبله (lib/share.ts، lib/tv-board.ts، lib/tenants.ts).
 */
export function withTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
  if (!UUID.test(tenantId)) throw new Error("withTenant: invalid tenant id");
  return als.run({ tenantId }, fn);
}
/** المستأجر الحالي: الصريح، وإلا من الطلب (الجلسة أو المفتاح الداخلي) إن كان نشطاً، وإلا خطأ */
export async function requireTenantId(): Promise<string> {
  const explicit = als.getStore()?.tenantId;
  if (explicit) return explicit;
  const { requestTenant } = await import("./request-tenant");
  return activeTenantOrThrow(await requestTenant());
}
/** المستأجر الحالي إن وُجد (للعرض قبل الدخول)، بلا خطأ */
export async function optionalTenantId(): Promise<string | null> {
  try { return await requireTenantId(); } catch (e) { if (e instanceof TenantUnboundError) return null; throw e; }
}

async function bound<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const tenantId = await requireTenantId();
  const client = await (await readyPool()).connect();
  try {
    // المعرّف تحقق شكله (UUID) فيُضمَّن حرفياً: طلب واحد للبدء والضبط
    await client.query(`begin; select set_config('app.tenant_id', '${tenantId}', true)`);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** استعلام في مستأجر الطلب/السياق */
export const db: Queryable = { query: (text, values) => bound((c) => c.query(text, values as unknown[])) };
/** معاملة في مستأجر الطلب/السياق، مع commit/rollback تلقائي */
export const withTx = <T>(fn: (c: PoolClient) => Promise<T>): Promise<T> => bound(fn);

/** بلا مستأجر: الجداول العامة ودوال البحث قبل معرفة المستأجر فقط */
export const unbound: Queryable = { query: async (text, values) => (await readyPool()).query(text, values as unknown[]) };
/** معاملة بلا مستأجر (جداول عامة فقط، مثل auth_throttle) */
export async function unboundTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await (await readyPool()).connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** يغلق الـ Pool (السكربتات والاختبارات) */
export async function endPool(): Promise<void> {
  const p = g.__pool;
  g.__pool = undefined;
  roleOk = null;
  if (p) await p.end();
}
