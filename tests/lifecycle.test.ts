import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { runtimeUrl, useDefaultTenant } from "./helpers/tenant";

// Tenant lifecycle (Phase 4B): suspension takes effect on the next request everywhere a company is resolved.
// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.LIFECYCLE_TEST_DATABASE_URL;
if (!url || !/^elevator_lifecycle_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set LIFECYCLE_TEST_DATABASE_URL to a dedicated elevator_lifecycle_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production

let db: typeof import("../lib/db");
let auth: typeof import("../lib/auth");
let rt: typeof import("../lib/request-tenant");
let tenants: typeof import("../lib/tenants");
let sc: typeof import("../lib/session-cookie");
let share: typeof import("../lib/share");
let tv: typeof import("../lib/tv-board");
const setup = new Pool({ connectionString: url });
const run = promisify(execFile);
let A: string, B: string, userA: string, cookieA: string;
const setStatus = (id: string, s: "active" | "suspended") => setup.query(`update tenants set status = $2 where id = $1`, [id, s]);

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  await useDefaultTenant(setup);
  A = (await setup.query(`select create_tenant('alpha', 'شركة ألفا') as id`)).rows[0].id;
  B = (await setup.query(`select create_tenant('beta', 'شركة بيتا') as id`)).rows[0].id;
  db = await import("../lib/db");
  auth = await import("../lib/auth");
  rt = await import("../lib/request-tenant");
  tenants = await import("../lib/tenants");
  sc = await import("../lib/session-cookie");
  share = await import("../lib/share");
  tv = await import("../lib/tv-board");
  await db.withTenant(A, async () => {
    userA = (await db.db.query(`insert into users (username, display_name, password_hash, role_id)
      select 'owner', 'owner', $1, id from roles where is_admin limit 1 returning id`, [await auth.hashPassword("Owner-Pass-1")])).rows[0].id;
    cookieA = (await auth.createSession(userA)).cookieValue;
  });
});
after(async () => { await setup.end(); await db?.endPool(); });

test("a session resolves to its company and status; suspension and reactivation show on the very next lookup", async () => {
  assert.deepEqual(await rt.resolveRequestTenant({ cookie: cookieA }), { id: A, status: "active" });
  await setStatus(A, "suspended");
  try {
    assert.deepEqual(await rt.resolveRequestTenant({ cookie: cookieA }), { id: A, status: "suspended" });
  } finally { await setStatus(A, "active"); }
  assert.deepEqual(await rt.resolveRequestTenant({ cookie: cookieA }), { id: A, status: "active" });
  const forged = cookieA.slice(0, -1) + (cookieA.endsWith("0") ? "1" : "0");   // always a different last digit
  assert.equal(await rt.resolveRequestTenant({ cookie: forged }), null, "a forged cookie resolves nothing");
  assert.equal(await rt.resolveRequestTenant({}), null);
});

test("the signed-in user: a suspended company raises TenantSuspendedError (403), never a user; reactivation restores it", async () => {
  assert.equal((await auth.userFromCookie(cookieA))?.id, userA);
  await setStatus(A, "suspended");
  try {
    await assert.rejects(auth.userFromCookie(cookieA), (e: unknown) =>
      e instanceof db.TenantSuspendedError && (e as { status: number }).status === 403 && (e as Error).message === db.SUSPENDED_MESSAGE);
  } finally { await setStatus(A, "active"); }
  assert.equal((await auth.userFromCookie(cookieA))?.id, userA);
  assert.equal(await auth.userFromCookie(undefined), null);
  assert.equal(await auth.userFromCookie("garbage"), null);
});

test("requireTenantId rule: unbound → TenantUnboundError, suspended → TenantSuspendedError; explicit withTenant still serves operator tools", async () => {
  assert.throws(() => db.activeTenantOrThrow(null), db.TenantUnboundError);
  assert.throws(() => db.activeTenantOrThrow({ id: A, status: "suspended" }), db.TenantSuspendedError);
  assert.equal(db.activeTenantOrThrow({ id: A, status: "active" }), A);
  await setStatus(A, "suspended");
  try {
    const n = await db.withTenant(A, async () => (await db.db.query(`select count(*)::int n from users`)).rows[0].n);
    assert.equal(n, 1, "jobs and operator scripts bind a company explicitly and are not blocked");
  } finally { await setStatus(A, "active"); }
});

test("PDF generator path: x-tenant-id only with the right internal key, and it carries the company status", async () => {
  const key = await sc.internalKey();
  assert.deepEqual(await rt.resolveRequestTenant({ internalKey: key, tenantHeader: A }), { id: A, status: "active" });
  assert.equal(await rt.resolveRequestTenant({ internalKey: key.slice(0, -1) + "x", tenantHeader: A }), null);
  assert.equal(await rt.resolveRequestTenant({ tenantHeader: A }), null);
  assert.equal(await rt.resolveRequestTenant({ internalKey: key, tenantHeader: randomUUID() }), null, "an unknown company");
  assert.equal(await rt.resolveRequestTenant({ internalKey: key, tenantHeader: "not-a-uuid" }), null);
  await setStatus(A, "suspended");
  try {
    const t = await rt.resolveRequestTenant({ internalKey: key, tenantHeader: A });
    assert.deepEqual(t, { id: A, status: "suspended" });
    assert.throws(() => db.activeTenantOrThrow(t), db.TenantSuspendedError);
  } finally { await setStatus(A, "active"); }
});

test("share links of a suspended company answer like invalid links (404); they work again after reactivation", async () => {
  const { token } = share.signShare(A, randomUUID());
  assert.equal((await tenants.activeShareLink(token))?.tenantId, A);
  await setStatus(A, "suspended");
  try { assert.equal(await tenants.activeShareLink(token), null); } finally { await setStatus(A, "active"); }
  assert.equal((await tenants.activeShareLink(token))?.tenantId, A);
  assert.equal(await tenants.activeShareLink(token.replace(A, B)), null, "the signature binds the company");
});

test("office TV: the code stops resolving for a suspended company, and the live connection's check turns false", async () => {
  const code = await db.withTenant(A, () => tv.rotateTvToken());
  assert.equal(await tv.tvTenant(code), A);
  assert.equal(await tenants.isActiveTenant(A), true);
  await setStatus(A, "suspended");
  try {
    assert.equal(await tv.tvTenant(code), null);
    assert.equal(await tenants.isActiveTenant(A), false, "heartbeat/refresh re-check closes the stream");
  } finally { await setStatus(A, "active"); }
  assert.equal(await tv.tvTenant(code), A);
});

test("public brand lookup, sole-company fallback and scheduled jobs skip suspended companies", async () => {
  assert.equal(await tenants.activeTenantBySlug(" ALPHA "), A);
  assert.ok((await tenants.activeTenantIds()).includes(A));
  await setStatus(A, "suspended");
  try {
    assert.equal(await tenants.activeTenantBySlug("alpha"), null);
    assert.equal((await tenants.tenantBySlug("alpha"))?.status, "suspended");
    assert.ok(!(await tenants.activeTenantIds()).includes(A));
    const ran: string[] = [];
    await tenants.forEachTenant(async (t) => { ran.push(t); });
    assert.ok(!ran.includes(A) && ran.includes(B));
  } finally { await setStatus(A, "active"); }
  assert.equal(await tenants.soleTenantId(), null, "three active companies: no fallback");
});

test("session_tenant / tenant_status: SECURITY DEFINER, fixed search_path, no PUBLIC execute; the runtime role still cannot change a status", async () => {
  const fns = (await setup.query(
    `select p.proname, p.prosecdef, p.proconfig, has_function_privilege('elevator_app', p.oid, 'execute') as app,
            exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as public_exec
       from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('session_tenant', 'tenant_status') order by 1`)).rows;
  assert.deepEqual(fns.map((f) => [f.proname, f.prosecdef, f.proconfig, f.app, f.public_exec]), [
    ["session_tenant", true, ["search_path=public, pg_temp"], true, false],
    ["tenant_status", true, ["search_path=public, pg_temp"], true, false],
  ]);
  await assert.rejects(db.withTenant(A, () => db.db.query(`update tenants set status = 'suspended' where id = $1`, [A])), { code: "42501" });
  assert.equal((await setup.query(`select status from tenants where id = $1`, [A])).rows[0].status, "active");
});

test("scripts/tenant-status.ts suspends and reactivates, stamps status_changed_at and audits inside that company", async () => {
  const env = { ...process.env, ADMIN_DATABASE_URL: url };
  const cli = (...a: string[]) => run("npx", ["tsx", "scripts/tenant-status.ts", ...a], { env });
  const out = JSON.parse((await cli("--slug", "beta", "--suspend", "--reason", "فاتورة متأخرة")).stdout);
  assert.deepEqual(out, { ok: true, tenant: "beta", status: "suspended", changed: true });
  const row = (await setup.query(`select status, status_changed_at from tenants where id = $1`, [B])).rows[0];
  assert.equal(row.status, "suspended");
  assert.ok(row.status_changed_at instanceof Date);
  assert.equal(JSON.parse((await cli("--slug", "beta", "--activate")).stdout).changed, true);
  assert.equal(JSON.parse((await cli("--slug", "beta", "--activate")).stdout).changed, false, "no-op when already active");
  const audits = (await setup.query(`select tenant_id, username, action, target, detail from audit_log where action like 'tenant.%' order by id`)).rows;
  assert.deepEqual(audits.map((a) => [a.tenant_id, a.username, a.action, a.target, a.detail]), [
    [B, "operator", "tenant.suspend", "beta", "فاتورة متأخرة"],
    [B, "operator", "tenant.activate", "beta", null],
  ]);
  await assert.rejects(cli("--slug", "no-such-co", "--suspend"), (e: { code?: number; stderr?: string }) => e.code === 1 && /لا توجد منشأة/.test(e.stderr ?? ""));
  await assert.rejects(cli("--slug", "beta"), (e: { code?: number }) => e.code === 1);
});
