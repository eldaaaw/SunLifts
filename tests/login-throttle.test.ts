import { after, before, beforeEach, test, inDefaultTenant, runtimeUrl, useDefaultTenant } from "./helpers/tenant";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Pool } from "pg";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.LOGIN_TEST_DATABASE_URL;
if (!url || !/^elevator_auth_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set LOGIN_TEST_DATABASE_URL to a dedicated elevator_auth_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production

let db: typeof import("../lib/db");
let auth: typeof import("../lib/auth");
let lt: typeof import("../lib/login-throttle");
let la: typeof import("../lib/login-attempt");
let dc: typeof import("../lib/device-cookie");
let ph: typeof import("../lib/phone");
let admin: typeof import("../lib/admin");
let ACME: string;                                  // a second company (create_tenant), for per-tenant login tests
const setup = new Pool({ connectionString: url });
const users: Record<string, { id: string }> = {};
const PW = "Correct-Horse-9";
const MIN = 60_000;
let T: string;                                     // default tenant id
const acct = (name: string) => `acct:${T}:${name}`;   // per-tenant account bucket

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  T = await useDefaultTenant(setup);
  ACME = (await setup.query(`select create_tenant('acme', 'Acme') as id`)).rows[0].id;
  await inDefaultTenant(async () => {
  db = await import("../lib/db");
  auth = await import("../lib/auth");
  lt = await import("../lib/login-throttle");
  la = await import("../lib/login-attempt");
  dc = await import("../lib/device-cookie");
  ph = await import("../lib/phone");
  admin = await import("../lib/admin");
  const role = (await db.db.query(`select id from roles where not is_admin order by name limit 1`)).rows[0].id;
  const hash = await auth.hashPassword(PW);
  for (const name of ["alice", "bob", "carol", "dave", "erin", "frank"])
    users[name] = (await db.db.query(`insert into users (username, display_name, password_hash, role_id) values ($1, $1, $2, $3) returning id`, [name, hash, role])).rows[0];
  });
});
beforeEach(async () => { await setup.query("truncate auth_throttle, audit_log"); });   // cleanup is an admin action
after(async () => { await setup.end(); await db?.endPool(); });

const at = (t0: number, ms: number) => new Date(t0 + ms);
const login = (username: string, password: string, now: Date, ip: string | null = "192.168.3.10", deviceCookie?: string) =>
  la.attemptLogin({ identifier: username, password, ip, deviceCookie, now });
const row = async (key: string) => (await db.db.query(`select failures, blocked_until from auth_throttle where key = $1`, [key])).rows[0];
const audits = async (action: string) => (await db.db.query(`select username, detail from audit_log where action = $1 order by id`, [action])).rows;

/* ---------- pure policy ---------- */

test("nextState: 5 free failures, then 1 → 2 → 4 → 8 → 15 min (cap); counter decays after 24 h quiet", () => {
  const t0 = Date.UTC(2026, 0, 1);
  let s: ReturnType<typeof lt.nextState> | null = null;
  const waits: number[] = [];
  for (let i = 0; i < 10; i++) {
    const now = new Date(t0 + i * 1000);
    s = lt.nextState(s, now, lt.ACCOUNT_POLICY);
    waits.push(s.blockedUntil ? (s.blockedUntil.getTime() - now.getTime()) / MIN : 0);
  }
  assert.deepEqual(waits, [0, 0, 0, 0, 1, 2, 4, 8, 15, 15]);
  const later = lt.nextState(s, new Date(t0 + 9000 + 24 * 60 * MIN), lt.ACCOUNT_POLICY);
  assert.equal(later.failures, 1);
  assert.equal(later.blockedUntil, null);
});

test("nextState: IP spray window — 30 failures in 15 min block 15 min; the window restarts after 15 min", () => {
  const t0 = Date.UTC(2026, 0, 1);
  let s: ReturnType<typeof lt.nextState> | null = null;
  for (let i = 0; i < 29; i++) s = lt.nextState(s, new Date(t0 + i * 1000), lt.IP_POLICY);
  assert.equal(s!.blockedUntil, null);
  s = lt.nextState(s, new Date(t0 + 29_000), lt.IP_POLICY);
  assert.equal(s.blockedUntil!.getTime(), t0 + 29_000 + 15 * MIN);
  const fresh = lt.nextState(s, new Date(t0 + 15 * MIN + 1), lt.IP_POLICY);
  assert.equal(fresh.failures, 1);
});

/* ---------- login ---------- */

test("4 failures pass through, the 5th blocks for 60 s; while blocked even the right password gets 429 and is not counted", async () => {
  const t0 = Date.UTC(2026, 1, 1, 9);
  for (let i = 0; i < 4; i++) assert.equal((await login("alice", "nope", at(t0, i * 1000))).ok, false);
  assert.equal((await row(acct("alice"))).blocked_until, null);
  const fifth = await login("alice", "nope", at(t0, 4000));
  assert.deepEqual(fifth, { ok: false, status: 401, error: la.WRONG_CREDENTIALS });   // the attempt that triggers the block still reads "wrong"
  const blocked = await login("alice", PW, at(t0, 14_000));
  assert.equal(blocked.ok, false);
  assert.equal(!blocked.ok && blocked.status, 429);
  assert.equal(!blocked.ok && blocked.status === 429 && blocked.retryAfterSec, 50);
  assert.match(!blocked.ok ? blocked.error : "", /دقيقة/);
  assert.equal((await row(acct("alice"))).failures, 5, "blocked attempts are not counted");
  const ok = await login("alice", PW, at(t0, 64_001));
  assert.equal(ok.ok, true);
  assert.equal(await row(acct("alice")), undefined, "success clears the account bucket");
});

test("backoff doubles after each expiry and caps at 15 min", async () => {
  const t0 = Date.UTC(2026, 1, 2, 9);
  let now = t0;
  for (let i = 0; i < 4; i++) await login("bob", "nope", at(now += 1000, 0));
  const waits: number[] = [];
  for (let i = 0; i < 6; i++) {
    await login("bob", "nope", at(now += 1000, 0));
    const until = (await row(acct("bob"))).blocked_until as Date;
    waits.push(Math.round((until.getTime() - now) / MIN));
    now = until.getTime();                                 // next attempt right after the block ends
  }
  assert.deepEqual(waits, [1, 2, 4, 8, 15, 15]);
});

test("Issue 3 regression: rotating (spoofed) IPs does not evade the account bucket", async () => {
  const t0 = Date.UTC(2026, 1, 3, 9);
  for (let i = 0; i < 5; i++) await login("carol", "nope", at(t0, i * 1000), `10.0.0.${i + 1}`);
  const fromNewIp = await login("carol", PW, at(t0, 6000), "10.9.9.9");
  assert.equal(!fromNewIp.ok && fromNewIp.status, 429);
  const noIp = await login("carol", PW, at(t0, 7000), null);
  assert.equal(!noIp.ok && noIp.status, 429);
});

test("unknown usernames are throttled exactly like real ones (no account enumeration)", async () => {
  const t0 = Date.UTC(2026, 1, 4, 9);
  const real: unknown[] = [], ghost: unknown[] = [];
  for (let i = 0; i < 6; i++) {
    real.push(await login("dave", "nope", at(t0, i * 1000), "10.1.0.1"));
    ghost.push(await login("no-such-user", "nope", at(t0, i * 1000), "10.1.0.2"));
  }
  assert.deepEqual(ghost, real);
});

test("username matching is case/space-insensitive for the bucket", async () => {
  const t0 = Date.UTC(2026, 1, 5, 9);
  for (const [i, u] of ["Erin", "ERIN", " erin", "erin ", "eRiN"].entries()) await login(u, "nope", at(t0, i * 1000));
  const r = await login("erin", PW, at(t0, 6000));
  assert.equal(!r.ok && r.status, 429);
});

test("known device: a valid device cookie bypasses an attacker-caused account block; forged or foreign cookies do not", async () => {
  const t0 = Date.UTC(2026, 1, 6, 9);
  const first = await login("frank", PW, at(t0, 0));
  assert.ok(first.ok);
  const cookie = first.ok ? first.deviceCookie : "";
  assert.ok(dc.verifyDeviceCookie(cookie, users.frank.id));
  for (let i = 1; i <= 5; i++) await login("frank", "nope", at(t0, i * 1000), "203.0.113.66");   // attacker, no cookie
  assert.equal((r => !r.ok && r.status)(await login("frank", PW, at(t0, 7000))), 429, "unknown devices are blocked");

  const mine = await login("frank", PW, at(t0, 8000), "192.168.3.10", cookie);
  assert.ok(mine.ok, "the owner's usual browser still gets in");
  assert.equal(mine.ok && mine.deviceCookie, cookie, "a known device keeps its cookie");

  const tampered = cookie.slice(0, -1) + (cookie.endsWith("0") ? "1" : "0");
  assert.equal((r => !r.ok && r.status)(await login("frank", PW, at(t0, 9000), "192.168.3.10", tampered)), 429);
  const other = await login("alice", PW, at(t0, 10_000));       // alice's own device cookie, presented for frank
  assert.equal((r => !r.ok && r.status)(await login("frank", PW, at(t0, 11_000), "192.168.3.10", other.ok ? other.deviceCookie : "")), 429);
  assert.equal((r => !r.ok && r.status)(await login("frank", PW, at(t0, 12_000), "192.168.3.10", "garbage")), 429);
});

test("device bucket throttles on its own, and success resets only the bucket that was used", async () => {
  const t0 = Date.UTC(2026, 1, 7, 9);
  const first = await login("alice", PW, at(t0, 0));
  const cookie = first.ok ? first.deviceCookie : "";
  const devKey = lt.throttleKey.device(cookie.split(".")[0], users.alice.id);
  for (let i = 1; i <= 3; i++) await login("alice", "nope", at(t0, i * 1000));                       // account bucket: 3
  for (let i = 4; i <= 8; i++) await login("alice", "nope", at(t0, i * 1000), "192.168.3.10", cookie); // device bucket: 5 → blocked
  assert.equal((await row(devKey)).failures, 5);
  assert.equal((await row(acct("alice"))).failures, 3, "device failures do not touch the account bucket");
  assert.equal((r => !r.ok && r.status)(await login("alice", PW, at(t0, 9000), "192.168.3.10", cookie)), 429);
  const viaAccount = await login("alice", PW, at(t0, 10_000));      // no cookie: account bucket (3) is not blocked
  assert.ok(viaAccount.ok);
  assert.equal(await row(acct("alice")), undefined);
  assert.equal((await row(devKey)).failures, 5, "an account success does not clear the device bucket");
});

test("shared office IP: one user's mistakes don't lock out coworkers; spraying many accounts blocks that IP only", async () => {
  const t0 = Date.UTC(2026, 1, 8, 9);
  const office = "192.168.3.1";
  for (let i = 0; i < 10; i++) await login("bob", "nope", at(t0, i * 1000), office);
  assert.equal((r => !r.ok && r.status)(await login("bob", PW, at(t0, 11_000), office)), 429, "bob is throttled");
  assert.ok((await login("carol", PW, at(t0, 12_000), office)).ok, "carol on the same IP is not");

  const sprayer = "198.51.100.7";
  const carolCookie = (await login("carol", PW, at(t0, 13_000), office));
  for (let i = 0; i < 30; i++) await login(`victim${i}`, "Summer2026", at(t0, 20_000 + i * 1000), sprayer);
  assert.equal((await row(`ip:${sprayer}`)).failures, 30);
  assert.equal((r => !r.ok && r.status)(await login("dave", PW, at(t0, 60_000), sprayer)), 429, "the spraying IP is blocked");
  assert.ok((await login("dave", PW, at(t0, 61_000), "198.51.100.8")).ok, "other IPs are not");
  assert.ok((await login("carol", PW, at(t0, 62_000), sprayer, carolCookie.ok ? carolCookie.deviceCookie : "")).ok,
    "a known device behind the blocked IP still gets in");
  // bob's attempts 6..10 were refused while his account was blocked, so they are not counted anywhere (not even the IP)
  assert.equal(await row(`ip:${office}`).then((r) => r?.failures), 5, "the office IP is far from its 30 limit");
});

test("no trusted IP (dev / next start): only the account bucket is used", async () => {
  const t0 = Date.UTC(2026, 1, 9, 9);
  await login("erin", "nope", at(t0, 0), null);
  const keys = (await db.db.query(`select key from auth_throttle order by key`)).rows.map((r) => r.key);
  assert.deepEqual(keys, [acct("erin")]);
});

test("concurrent failures on one key are all counted (row lock), as needed across app instances", async () => {
  const now = new Date(Date.UTC(2026, 1, 10, 9));
  await Promise.all(Array.from({ length: 20 }, () => lt.recordFailure([{ key: "acct:race", policy: lt.ACCOUNT_POLICY }], now)));
  assert.equal((await row("acct:race")).failures, 20);
  await Promise.all(Array.from({ length: 10 }, (_, i) => lt.recordFailure([
    { key: "ip:203.0.113.1", policy: lt.IP_POLICY }, { key: `acct:race${i % 2}`, policy: lt.ACCOUNT_POLICY }], now)));   // mixed keys, no deadlock
  assert.equal((await row("ip:203.0.113.1")).failures, 10);
});

test("audit: every failure logs the trusted IP; login.throttled is logged once when a block starts", async () => {
  const t0 = Date.UTC(2026, 1, 11, 9);
  for (let i = 0; i < 7; i++) await login("dave", "nope", at(t0, i * 1000), "192.168.3.44");   // 5 counted, then 2 blocked
  const failed = await audits("login.failed");
  assert.equal(failed.length, 5);
  assert.ok(failed.every((r) => r.username === "dave" && r.detail === "ip=192.168.3.44"));
  const throttled = await audits("login.throttled");
  assert.equal(throttled.length, 1);
  assert.match(throttled[0].detail, /^ip=192\.168\.3\.44 bucket=acct failures=5 until=2026-02-11T09:01:04\.000Z$/);
  assert.equal((await row(acct("dave"))).failures, 5, "the two blocked attempts were neither counted nor logged");
  await login("erin", "nope", at(t0, 8000), null);               // no trusted IP (dev / next start)
  assert.equal((await audits("login.failed")).at(-1)!.detail, "ip=unknown");
});

/* ---------- confirm, prune, admin helper ---------- */

test("confirmPasswordAttempt: per-user bucket regardless of IP, audited, cleared on success", async () => {
  const t0 = Date.UTC(2026, 1, 12, 9);
  const me = { id: users.bob.id, username: "bob", displayName: "bob", roleId: "", roleName: "", isAdmin: false, permissions: [] };
  for (let i = 0; i < 5; i++)
    await assert.rejects(auth.confirmPasswordAttempt(me, "nope", "test.action", { ip: `10.2.0.${i}`, now: at(t0, i * 1000) }), { status: 401 });
  await assert.rejects(auth.confirmPasswordAttempt(me, PW, "test.action", { ip: "10.2.9.9", now: at(t0, 6000) }), { status: 429 });
  assert.equal((await audits("confirm.throttled")).length, 1);
  await auth.confirmPasswordAttempt(me, PW, "test.action", { ip: "10.2.9.9", now: at(t0, 65_000) });
  assert.equal(await row(`confirm:${users.bob.id}`), undefined);
  assert.equal((await audits("confirm")).at(-1)!.detail, "ip=10.2.9.9");
});

test("pruneThrottle removes only rows that can no longer matter", async () => {
  const now = new Date(Date.UTC(2026, 1, 13, 9));
  const ago = (ms: number) => new Date(now.getTime() - ms);
  await db.db.query(`insert into auth_throttle (key, failures, window_started_at, last_failure_at, blocked_until) values
    ('acct:old', 3, $1, $1, null), ('acct:recent', 3, $2, $2, null), ('acct:blocked', 9, $1, $1, $3)`,
    [ago(25 * 60 * MIN), ago(MIN), new Date(now.getTime() + MIN)]);
  await lt.pruneThrottle(now);
  const keys = (await db.db.query(`select key from auth_throttle order by key`)).rows.map((r) => r.key);
  assert.deepEqual(keys, ["acct:blocked", "acct:recent"]);
});

test("clearLoginThrottle(username) unlocks that user's account, devices and confirm buckets only", async () => {
  const now = new Date(Date.UTC(2026, 1, 14, 9));
  const id = users.carol.id;
  for (const key of [acct("carol"), `dev:${"a".repeat(32)}:${id}`, `confirm:${id}`, acct("alice"), `confirm:${users.alice.id}`, "ip:192.168.3.1"])
    await lt.recordFailure([{ key, policy: lt.ACCOUNT_POLICY }], now);
  assert.equal(await lt.clearLoginThrottle("  Carol "), 3);
  const keys = (await db.db.query(`select key from auth_throttle order by key`)).rows.map((r) => r.key);
  assert.deepEqual(keys, [acct("alice"), `confirm:${users.alice.id}`, "ip:192.168.3.1"].sort());
  assert.equal(await lt.clearLoginThrottle("nobody"), 0);
});

test("waitText: Arabic minute forms", () => {
  assert.deepEqual([30, 60, 61, 120, 180, 600, 660, 900].map(lt.waitText), ["دقيقة", "دقيقة", "دقيقتين", "دقيقتين", "3 دقائق", "10 دقائق", "11 دقيقة", "15 دقيقة"]);
});

/* ---------- Phase 4A step 4: company code, Saudi mobile login, per-tenant buckets ---------- */

const status = (r: Awaited<ReturnType<typeof login>>) => (r.ok ? 200 : r.status);

test("saudiMobile: 05…, 5…, 9665…, +9665…, 009665…, separators and Arabic digits → 05XXXXXXXX; SQL normalize_sa_mobile agrees", async () => {
  const ok = ["0551234567", "551234567", "966551234567", "+966551234567", "00966551234567", "+966 55 123 4567", "055-123-4567",
    "(055) 123 4567", "٠٥٥١٢٣٤٥٦٧", "۰۵۵۱۲۳۴۵۶۷", " +966 0551234567 "];
  for (const v of ok) assert.equal(ph.saudiMobile(v), "0551234567", v);
  const bad = ["", "055123456", "05512345678", "0451234567", "1234567890", "alice", "ali5", "055123456x", "+1 555 123 4567", "+44 7700 900123"];
  for (const v of bad) assert.equal(ph.saudiMobile(v), null, v);
  const sql = (await setup.query(`select v, normalize_sa_mobile(v) as n from unnest($1::text[]) v`, [[...ok, ...bad]])).rows;
  for (const r of sql) assert.equal(r.n, ph.saudiMobile(r.v), `SQL vs TS for ${JSON.stringify(r.v)}`);
});

test("phone login: every Saudi format finds the user; phone and username share one account bucket", async () => {
  await db.db.query(`update users set phone = '0551234567' where id = $1`, [users.bob.id]);
  try {
    const t0 = Date.UTC(2026, 2, 1, 9);
    for (const [i, v] of ["0551234567", "+966 55 123 4567", "966551234567", "551234567", "٠٥٥١٢٣٤٥٦٧"].entries()) {
      const r = await login(v, PW, at(t0, i * 1000));
      assert.equal(r.ok && r.user.id, users.bob.id, v);
    }
    for (let i = 0; i < 3; i++) await login("0551234567", "nope", at(t0, 10_000 + i * 1000));
    for (let i = 0; i < 2; i++) await login(" BOB ", "nope", at(t0, 20_000 + i * 1000));
    assert.equal((await row(acct("bob"))).failures, 5, "one bucket per account, whichever identifier was typed");
    assert.equal(status(await login("+966551234567", PW, at(t0, 30_000))), 429);
    assert.equal(status(await login("bob", PW, at(t0, 31_000))), 429);
    await login("+966 59 000 0000", "nope", at(t0, 40_000));                 // unknown phone: its canonical form
    assert.equal((await row(acct("0590000000"))).failures, 1);
  } finally {
    await db.db.query(`update users set phone = '' where id = $1`, [users.bob.id]);
  }
});

test("an identifier that is one user's username and another user's phone signs in the username", async () => {
  const role = (await db.db.query(`select id from roles where not is_admin order by name limit 1`)).rows[0].id;
  const numeric = (await db.db.query(`insert into users (username, display_name, password_hash, role_id) values ('0561111111', 'n', $1, $2) returning id`,
    [await auth.hashPassword(PW), role])).rows[0].id;
  await db.db.query(`update users set phone = '0561111111' where id = $1`, [users.carol.id]);
  try {
    const t0 = Date.UTC(2026, 2, 2, 9);
    assert.equal((r => r.ok && r.user.id)(await login("0561111111", PW, at(t0, 0))), numeric);
    assert.equal((r => r.ok && r.user.id)(await login("+966561111111", PW, at(t0, 1000))), users.carol.id, "other formats are only a phone");
  } finally {
    await db.db.query(`update users set phone = '' where id = $1`, [users.carol.id]);
    await db.db.query(`delete from users where id = $1`, [numeric]);
  }
});

test("users.phone: saved as 05XXXXXXXX, unique within a company (not across companies), non-Saudi numbers rejected", async () => {
  const boss = { id: "00000000-0000-4000-8000-000000000001", isAdmin: true };   // the acting admin (not a row: only isAdmin/id matter)
  const gina = await admin.createUser({ username: "gina", displayName: "gina", password: PW, phone: "+966 50 111 2222" }, boss);
  try {
    assert.equal((await db.db.query(`select phone from users where id = $1`, [gina])).rows[0].phone, "0501112222");
    await assert.rejects(admin.createUser({ username: "hank", displayName: "hank", password: PW, phone: "0501112222" }, boss), { status: 409, message: /الجوال/ });
    await assert.rejects(admin.createUser({ username: "hank", displayName: "hank", password: PW, phone: "12345" }, boss), { status: 400 });
    await assert.rejects(admin.updateUser(users.erin.id, boss, { phone: "966501112222" }), { status: 409, message: /الجوال/ });
    await assert.rejects(admin.createUser({ username: "GINA", displayName: "x", password: PW }, boss), { status: 409, message: /اسم المستخدم/ });
    await assert.rejects(db.db.query(`update users set phone = '+966501112222' where id = $1`, [users.erin.id]), { code: "23514" });
    await admin.updateUser(gina, { id: gina, isAdmin: false }, { phone: "" });                      // clearing is allowed
    await admin.updateUser(gina, { id: gina, isAdmin: false }, { phone: "٠٥٠١١١٢٢٢٢" });
    const other = await db.withTenant(ACME, () => admin.createUser({ username: "gina", displayName: "gina", password: PW, phone: "0501112222" }, boss));
    await db.withTenant(ACME, () => db.db.query(`delete from users where id = $1`, [other]));
  } finally {
    await db.db.query(`delete from users where id = $1`, [gina]);
  }
});

test("company code: one username in two companies is two accounts, with separate passwords, buckets and audit logs", async () => {
  const PW2 = "Acme-Pass-77";
  const aliceAcme = await db.withTenant(ACME, async () => (await db.db.query(
    `insert into users (username, display_name, password_hash, role_id)
     select 'alice', 'alice', $1, id from roles where not is_admin order by name limit 1 returning id`, [await auth.hashPassword(PW2)])).rows[0].id);
  try {
    const t0 = Date.UTC(2026, 2, 3, 9);
    const go = (company: string, password: string, ms: number) =>
      la.loginToCompany({ companyCode: company, identifier: "alice", password, ip: null, now: at(t0, ms) });
    const a = await go(" ACME ", PW2, 0);
    assert.equal(a.ok && a.user.id, aliceAcme);
    assert.deepEqual(a.tenant, { id: ACME, code: "acme" });
    assert.equal((r => r.ok && r.user.id)(await go("default", PW, 1000)), users.alice.id);
    assert.equal(status(await go("acme", PW, 2000)), 401, "the other company's password does not open this account");
    for (let i = 0; i < 4; i++) await go("acme", "nope", 3000 + i * 1000);   // 1 + 4 = 5 failures: blocked
    assert.equal(status(await go("acme", PW2, 9000)), 429, "acme's alice is throttled");
    assert.equal(status(await go("default", PW, 10_000)), 200, "default's alice is not");
    assert.equal((await row(`acct:${ACME}:alice`)).failures, 5);
    assert.equal(await row(acct("alice")), undefined);
    assert.equal((await audits("login.failed")).length, 0, "nothing was logged in the default company");
    assert.equal((await db.withTenant(ACME, () => audits("login.failed"))).length, 5);
  } finally {
    await db.withTenant(ACME, () => db.db.query(`delete from users where id = $1`, [aliceAcme]));
  }
});

test("unknown or suspended company: the same 401 as a wrong password, counted on the IP only; a blank code needs a sole company", async () => {
  const t0 = Date.UTC(2026, 2, 4, 9);
  const go = (companyCode: string | null, password: string, ms: number, ip: string | null = "10.7.0.1") =>
    la.loginToCompany({ companyCode, identifier: "alice", password, ip, now: at(t0, ms) });
  for (const code of ["no-such-co", "Bad Code!", "x".repeat(60)]) {
    const r = await go(code, PW, 0);
    assert.deepEqual([r.ok, !r.ok && r.status, !r.ok && r.error, r.tenant], [false, 401, la.WRONG_CREDENTIALS, null], code);
  }
  const wrong = await go("default", "nope", 1000, "10.7.0.2");
  assert.equal(!wrong.ok && wrong.error, la.WRONG_CREDENTIALS, "same message as an unknown company");
  assert.equal((await row("ip:10.7.0.1")).failures, 3);
  const keys = (await db.db.query(`select key from auth_throttle order by key`)).rows.map((r) => r.key);
  assert.deepEqual(keys, [acct("alice"), "ip:10.7.0.1", "ip:10.7.0.2"].sort(), "unknown companies touch no account bucket");
  for (let i = 0; i < 27; i++) await go(`guess-${i}`, PW, 2000 + i);
  assert.equal(status(await go("default", PW, 3000)), 429, "guessing codes from one IP blocks that IP");

  await setup.query(`update tenants set status = 'suspended' where id = $1`, [ACME]);
  try {
    assert.equal(status(await go("acme", PW, 4000, null)), 401, "a suspended company cannot sign in");
    const sole = await go(null, PW, 5000, null);                           // the only active company left: default
    assert.equal(sole.ok && sole.user.id, users.alice.id);
    assert.deepEqual(sole.tenant, { id: T, code: null }, "no code to remember");
  } finally {
    await setup.query(`update tenants set status = 'active' where id = $1`, [ACME]);
  }
  await assert.rejects(go("", PW, 6000, null), { status: 400, message: la.COMPANY_REQUIRED });
});
