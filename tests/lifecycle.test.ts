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

/* ---------- 4B.3: self-serve signup ---------- */

const OWNER_PW = "Owner-Pass-123";
const tenantCount = async () => Number((await setup.query(`select count(*) from tenants`)).rows[0].count);
const form = (o: Partial<import("../lib/signup").SignupInput> = {}): import("../lib/signup").SignupInput => ({
  companyName: "شركة جاما", companyCode: "gamma", ownerName: "مالك المنشأة", username: "owner", phone: "0501230001",
  password: OWNER_PW, terms: true, ...o,
});

test("reserved slugs: the database list and lib/signup.ts are the same", async () => {
  const su = await import("../lib/signup");
  const sql = (await setup.query(`select reserved_slugs() as r`)).rows[0].r as string[];
  assert.deepEqual([...sql].sort(), [...su.RESERVED_SLUGS].sort());
  for (const s of ["admin", "api", "app", "www", "support", "default"]) assert.ok(sql.includes(s), s);
});

test("checkSlug: format, reserved (any case), taken, free", async () => {
  const su = await import("../lib/signup");
  assert.deepEqual(await su.checkSlug(" Al-Noor "), { ok: true, code: "al-noor" });
  for (const [v, reason] of [["-bad", "invalid"], ["bad slug", "invalid"], ["", "invalid"], ["ADMIN", "reserved"], ["www", "reserved"], ["alpha", "taken"]] as const)
    assert.equal((await su.checkSlug(v) as { reason?: string }).reason, reason, v);
});

test("signup creates the company and its owner together; the owner signs in with the new code only", async () => {
  const su = await import("../lib/signup");
  const la = await import("../lib/login-attempt");
  await setup.query("truncate auth_throttle");
  const r = await su.signup(form({ companyCode: " Gamma ", phone: "+966 50 123 0001" }), { ip: "10.9.0.1" });
  assert.ok(r.ok && !r.decoy);
  if (!r.ok || r.decoy) return;
  assert.equal(r.code, "gamma");
  const t = (await setup.query(`select slug, name, status, created_via, terms_accepted_at from tenants where id = $1`, [r.tenantId])).rows[0];
  assert.deepEqual([t.slug, t.name, t.status, t.created_via, t.terms_accepted_at instanceof Date], ["gamma", "شركة جاما", "active", "signup", true]);
  assert.equal(Number((await setup.query(`select count(*) from roles where tenant_id = $1`, [r.tenantId])).rows[0].count), 4, "seeded roles");
  assert.ok(Number((await setup.query(`select count(*) from field_options where tenant_id = $1`, [r.tenantId])).rows[0].count) > 0, "seeded lists");
  const u = (await setup.query(`select u.id, u.username, u.phone, u.must_change_password, r.is_admin from users u join roles r on r.id = u.role_id where u.tenant_id = $1`, [r.tenantId])).rows;
  assert.deepEqual(u.map((x) => [x.id, x.username, x.phone, x.must_change_password, x.is_admin]), [[r.userId, "owner", "0501230001", false, true]]);
  assert.equal((await setup.query(`select action, target from audit_log where tenant_id = $1`, [r.tenantId])).rows[0]?.action, "tenant.signup");
  const ok = await la.loginToCompany({ companyCode: "gamma", identifier: "0501230001", password: OWNER_PW, ip: null });
  assert.equal(ok.ok && ok.user.id, r.userId);
  assert.equal((await la.loginToCompany({ companyCode: "alpha", identifier: "owner", password: OWNER_PW, ip: null })).ok, false);
});

test("invalid signups never leave a company behind; the decoy field creates nothing", async () => {
  const su = await import("../lib/signup");
  await setup.query("truncate auth_throttle");
  const before = await tenantCount();
  const cases: [Partial<import("../lib/signup").SignupInput>, number, string][] = [
    [{ companyCode: "admin" }, 409, "companyCode"], [{ companyCode: "alpha" }, 409, "companyCode"], [{ companyCode: "x y" }, 400, "companyCode"],
    [{ terms: false }, 400, "terms"], [{ phone: "12345" }, 400, "phone"], [{ password: "short-pw" }, 400, "password"],
    [{ username: "a b" }, 400, "username"], [{ companyName: " " }, 400, "companyName"], [{ ownerName: "" }, 400, "ownerName"],
  ];
  for (const [o, status, field] of cases) {
    const r = await su.signup(form({ companyCode: "delta", ...o }), { ip: "10.9.0.2" });
    assert.deepEqual(r.ok ? "ok" : [r.status, r.field], [status, field], JSON.stringify(o));
  }
  assert.deepEqual(await su.signup(form({ companyCode: "delta", website: "http://spam.example" }), { ip: "10.9.0.2" }), { ok: true, decoy: true });
  assert.equal(await tenantCount(), before);
  assert.equal(await tenants.tenantBySlug("delta"), null);
  // the database checks again for callers that bypass lib/signup.ts
  await assert.rejects(db.unbound.query(`select * from signup_tenant('epsilon', 'Epsilon Co', 'bad name', 'o', 'scrypt$00$00', '0501230009', true)`), /username_invalid/);
  await assert.rejects(db.unbound.query(`select * from signup_tenant('api', 'Epsilon Co', 'owner', 'o', 'scrypt$00$00', '0501230009', true)`), /slug_reserved/);
  await assert.rejects(db.unbound.query(`select * from signup_tenant('epsilon', 'Epsilon Co', 'owner', 'o', 'plain', '0501230009', true)`), /password_invalid/);
  assert.equal(await tenantCount(), before);
});

test("two signups racing for one code: exactly one company is created", async () => {
  const su = await import("../lib/signup");
  await setup.query("truncate auth_throttle");
  const before = await tenantCount();
  const rs = await Promise.all([1, 2, 3].map((i) => su.signup(form({ companyCode: "zeta", phone: `050123010${i}` }), { ip: `10.9.1.${i}` })));
  assert.equal(rs.filter((r) => r.ok).length, 1);
  assert.deepEqual(rs.filter((r) => !r.ok).map((r) => !r.ok && [r.status, r.field]), [[409, "companyCode"], [409, "companyCode"]]);
  assert.equal(await tenantCount(), before + 1);
});

test("the runtime role creates companies only through signup_tenant (SECURITY DEFINER, fixed search_path, no PUBLIC)", async () => {
  await assert.rejects(db.unbound.query(`select create_tenant('eta', 'E')`), { code: "42501" });
  await assert.rejects(db.unbound.query(`insert into tenants (slug, name) values ('eta', 'E')`), { code: "42501" });
  const f = (await setup.query(`select p.prosecdef, p.proconfig, has_function_privilege('elevator_app', p.oid, 'execute') as app,
      exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as public_exec from pg_proc p where p.proname = 'signup_tenant'`)).rows[0];
  assert.deepEqual([f.prosecdef, f.proconfig, f.app, f.public_exec], [true, ["search_path=public, pg_temp"], true, false]);
});

test("rate limits: 3 signups per IP per day, 3 per phone per 30 days, 30 per hour overall; slug checks 60 per 15 min per IP", async () => {
  const su = await import("../lib/signup");
  await setup.query("truncate auth_throttle");
  const now = new Date();
  for (let i = 1; i <= 3; i++) assert.ok((await su.signup(form({ companyCode: `ip-co-${i}`, phone: `05012302${i}0` }), { ip: "10.9.2.1", now })).ok);
  const ipBlocked = await su.signup(form({ companyCode: "ip-co-4", phone: "0501230240" }), { ip: "10.9.2.1", now });
  assert.equal(!ipBlocked.ok && ipBlocked.status, 429);
  for (let i = 1; i <= 3; i++) assert.ok((await su.signup(form({ companyCode: `ph-co-${i}`, phone: "0501239999" }), { ip: `10.9.3.${i}`, now })).ok);
  assert.equal((r => !r.ok && r.status)(await su.signup(form({ companyCode: "ph-co-4", phone: "+966501239999" }), { ip: "10.9.3.9", now })), 429, "same phone, any format, any IP");
  assert.equal(await tenants.tenantBySlug("ph-co-4"), null);

  await setup.query(`insert into auth_throttle (key, failures, window_started_at, last_failure_at, blocked_until) values ($1, 30, $2, $2, $3)
     on conflict (key) do update set failures = 30, blocked_until = excluded.blocked_until`,
    [su.signupKey.global, now, new Date(now.getTime() + 60_000)]);
  assert.equal((r => !r.ok && r.status)(await su.signup(form({ companyCode: "gl-co", phone: "0501238888" }), { ip: "10.9.4.1", now })), 429, "global circuit breaker");

  for (let i = 0; i < 60; i++) assert.notEqual((await su.slugAvailability(`free-${i}`, "10.9.5.1", now)).ok === false && "throttled", "throttled");
  const r = await su.slugAvailability("free-x", "10.9.5.1", now);
  assert.equal(!r.ok && r.reason, "throttled");
  assert.equal((await su.slugAvailability("free-x", "10.9.5.2", now)).ok, true, "other IPs are not affected");
});

test("signup is off unless SIGNUP_ENABLED=true", async () => {
  const su = await import("../lib/signup");
  const old = process.env.SIGNUP_ENABLED;
  try {
    for (const v of [undefined, "", "1", "yes", "TRUE"]) { if (v === undefined) delete process.env.SIGNUP_ENABLED; else process.env.SIGNUP_ENABLED = v; assert.equal(su.signupEnabled(), false, String(v)); }
    process.env.SIGNUP_ENABLED = "true";
    assert.equal(su.signupEnabled(), true);
  } finally { if (old === undefined) delete process.env.SIGNUP_ENABLED; else process.env.SIGNUP_ENABLED = old; }
});
