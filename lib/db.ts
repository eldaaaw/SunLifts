import { Pool, types, type PoolClient } from "pg";

// نوع date يعود كنص "2026-09-10" كما هو. الافتراضي يحوّله إلى Date بمنتصف الليل المحلي،
// فيظهر يوماً سابقاً على خادم بتوقيت الرياض عند toISOString().
types.setTypeParser(1082, (v: string) => v);

// Pool واحد مشترك (يُحفظ على globalThis لتفادي تكراره عند Hot Reload في التطوير)
const g = globalThis as unknown as { __pool?: Pool };
/**
 * SSL لقواعد البيانات المُدارة (Supabase وغيرها):
 *  - DATABASE_CA   : شهادة المزوّد (PEM) => تشفير + تحقق كامل (الأفضل)
 *  - DATABASE_SSL=true : تشفير بدون التحقق من الشهادة (أسهل، وكافٍ للبداية)
 * مهم: لا تضع sslmode=... في DATABASE_URL، فهي تتجاوز هذه الإعدادات.
 */
const ssl = process.env.DATABASE_CA
  ? { ca: process.env.DATABASE_CA, rejectUnauthorized: true }
  : process.env.DATABASE_SSL === "true"
    ? { rejectUnauthorized: false }
    : undefined;

export const pool = (g.__pool ??= new Pool({ connectionString: process.env.DATABASE_URL, ssl, max: 10 }));

/** ما يُنفَّذ عليه الاستعلام: الـ Pool نفسه أو اتصال داخل معاملة (كلاهما يملك query بالتوقيع نفسه) */
export type Queryable = Pick<PoolClient, "query">;
/** رمز خطأ PostgreSQL (23505 تكرار، 23503 مرجع مفقود، 42P01 جدول غير موجود…) من خطأ مجهول النوع */
export const pgErrorCode = (e: unknown): string | undefined => (e as { code?: string } | null | undefined)?.code;

/** ينفّذ دالة داخل معاملة (Transaction) مع commit/rollback تلقائي. */
export async function withTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}
