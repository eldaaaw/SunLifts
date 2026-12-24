import nextEnv from "@next/env";
import pg from "pg";
nextEnv.loadEnvConfig(process.cwd());
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  connectionTimeoutMillis: 10000,
});
async function run() {
  const { rows } = await pool.query(
    "select generate_monthly_visits() as added",
  );
  console.log(
    `${new Date().toISOString()} Monthly visits generated: ${rows[0].added}`,
  );
}
if (process.argv.includes("--watch")) {
  const tick = () =>
    run().catch(() =>
      console.error(
        "Monthly visit generation failed. Check database connectivity and migration 012.",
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
