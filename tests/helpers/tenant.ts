import { after, before, beforeEach as nodeBeforeEach, test as nodeTest, type TestContext } from "node:test";
import type { Pool } from "pg";
import { withTenant } from "../../lib/db";

/**
 * Suites run their library code exactly as production does: connected as the runtime role elevator_app (no superuser,
 * no BYPASSRLS, owns nothing; lib/db.ts refuses anything else) and inside an explicit tenant (lib/db.ts throws without one).
 * The suite's own admin pool (setup) still resets the schema. Call useDefaultTenant(setup) in before() once schema.sql is
 * loaded, set DATABASE_URL to runtimeUrl(url) at the top, and use these wrappers.
 */
// Local test databases only; production sets its own generated APP_DB_PASSWORD (deploy/local).
export const TEST_APP_PASSWORD = "elevator_app_local";
export function runtimeUrl(adminUrl: string): string {
  const u = new URL(adminUrl);
  u.username = "elevator_app";
  u.password = TEST_APP_PASSWORD;
  return u.toString();
}
let tenantId: string | null = null;
export async function useDefaultTenant(setup: Pool): Promise<string> {
  await setup.query(`alter role elevator_app login password '${TEST_APP_PASSWORD}'`);
  // tenants is not readable by elevator_app before a tenant is bound (RLS): look it up with the admin pool
  tenantId = (await setup.query(`select id from tenants where slug = 'default'`)).rows[0].id as string;
  return tenantId;
}
export function inDefaultTenant<T>(fn: () => Promise<T> | T): Promise<T> {
  if (!tenantId) throw new Error("useDefaultTenant() must run in before() first");
  return withTenant(tenantId, async () => fn());
}
export const test = (name: string, fn: (t: TestContext) => unknown) => nodeTest(name, async (t) => { await inDefaultTenant(() => fn(t)); });
export const beforeEach = (fn: () => unknown) => nodeBeforeEach(async () => { await inDefaultTenant(fn); });
export { after, before };
