import { after, before, beforeEach as nodeBeforeEach, test as nodeTest, type TestContext } from "node:test";
import { unbound, withTenant } from "../../lib/db";

/**
 * Suites run their library calls inside an explicit tenant (lib/db.ts throws without one). This binds the fresh
 * install's "default" tenant: call useDefaultTenant() in before() once schema.sql is loaded, then use these wrappers.
 */
let tenantId: string | null = null;
export async function useDefaultTenant(): Promise<string> {
  tenantId = (await unbound.query(`select id from tenants where slug = 'default'`)).rows[0].id as string;
  return tenantId;
}
export function inDefaultTenant<T>(fn: () => Promise<T> | T): Promise<T> {
  if (!tenantId) throw new Error("useDefaultTenant() must run in before() first");
  return withTenant(tenantId, async () => fn());
}
export const test = (name: string, fn: (t: TestContext) => unknown) => nodeTest(name, async (t) => { await inDefaultTenant(() => fn(t)); });
export const beforeEach = (fn: () => unknown) => nodeBeforeEach(async () => { await inDefaultTenant(fn); });
export { after, before };
