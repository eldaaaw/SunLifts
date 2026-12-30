import nextEnv from "@next/env";
import pg from "pg";
nextEnv.loadEnvConfig(process.cwd());
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 10000,
});
// لكل مستأجر نشط في سياقه (app.tenant_id للمعاملة وحدها): الدالة ترى عقود المستأجر وحده تحت RLS
async function run() {
  const tenants = (await pool.query("select id from active_tenant_ids() as id")).rows.map((r) => r.id);
  const added = { generate_monthly_visits: 0, generate_pm_visits: 0 };
  // معاملة لكل دالة: تعذّر إحداهما لا يُلغي ما أنشأته الأخرى
  for (const t of tenants) for (const fn of Object.keys(added)) {
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("select set_config('app.tenant_id', $1, true)", [t]);
      added[fn] += (await c.query(`select ${fn}() as added`)).rows[0].added;
      await c.query("commit");
    } catch (e) {
      await c.query("rollback").catch(() => {});
      throw e;
    } finally { c.release(); }
  }
  console.log(`${new Date().toISOString()} Monthly visits generated: ${added.generate_monthly_visits}, PM visits: ${added.generate_pm_visits} (${tenants.length} tenants)`);
}
if (process.argv.includes("--watch")) {
  const tick = () =>
    run().catch(() =>
      console.error(
        "Monthly visit generation failed. Check database connectivity and migrations.",
      ),
    );
  await tick();
  const timer = setInterval(tick, 60 * 60 * 1000);
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, async () => {
      clearInterval(timer);
      await pool.end();
      process.exit(0);
    });
} else {
  try {
    await run();
  } finally {
    await pool.end();
  }
}
