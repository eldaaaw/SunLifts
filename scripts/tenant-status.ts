/**
 * إيقاف منشأة أو إعادة تفعيلها (أداة المشغّل، بدور الإدارة: elevator_app لا يكتب في tenants).
 *
 *   ADMIN_DATABASE_URL=postgres://<مالك القاعدة>@host/db npx tsx scripts/tenant-status.ts --slug acme --suspend [--reason "…"]
 *   ADMIN_DATABASE_URL=… npx tsx scripts/tenant-status.ts --slug acme --activate
 *
 * يسري فوراً: كل طلب يقرأ حالة منشأة جلسته (lib/request-tenant.ts)، فالطلب التالي لمستخدميها يُرفض (403 / صفحة /suspended)،
 * وروابط المشاركة وشاشة المكتب تتوقف. الجلسات لا تُحذف (يرى المستخدم سبب المنع) والبيانات باقية كما هي.
 * يُسجَّل الإجراء في «سجل العمليات» داخل المنشأة نفسها.
 */
import { Pool } from "pg";
import { normalizeCompanyCode } from "../lib/company-code";

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : undefined; };
const flag = (name: string) => process.argv.includes(`--${name}`);
function fail(msg: string): never { console.error(`tenant-status: ${msg}`); process.exit(1); }

async function main() {
  const url = process.env.ADMIN_DATABASE_URL ?? fail("ADMIN_DATABASE_URL مطلوب (دور مالك القاعدة، لا elevator_app)");
  const slug = normalizeCompanyCode(arg("slug")) ?? fail("--slug: رمز المنشأة");
  if (flag("suspend") === flag("activate")) fail("اختر --suspend أو --activate");
  const status = flag("suspend") ? "suspended" : "active";
  const reason = (arg("reason") ?? "").trim().slice(0, 300);

  const pool = new Pool({ connectionString: url, max: 1 });
  const c = await pool.connect();
  try {
    await c.query("begin");
    const t = (await c.query(`select id, status from tenants where slug = $1 for update`, [slug])).rows[0];
    if (!t) fail(`لا توجد منشأة بالرمز «${slug}»`);
    const changed = t.status !== status;
    if (changed) {
      await c.query(`update tenants set status = $2, status_changed_at = now() where id = $1`, [t.id, status]);
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.id]);   // insert_tenant_id() صارم
      await c.query(`insert into audit_log (username, action, target, detail) values ('operator', $1, $2, $3)`,
        [status === "suspended" ? "tenant.suspend" : "tenant.activate", slug, reason || null]);
    }
    await c.query("commit");
    console.log(JSON.stringify({ ok: true, tenant: slug, status, changed }));
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
    await pool.end();
  }
}

main().catch((e) => { console.error(`tenant-status: ${(e as Error).message}`); process.exit(1); });
