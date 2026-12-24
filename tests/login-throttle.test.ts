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
const setup = new Pool({ connectionString: url });
const users: Record<string, { id: string }> = {};
const PW = "Correct-Horse-9";
const MIN = 60_000;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  await useDefaultTenant(setup);
  await inDefaultTenant(async () => {
  db = await import("../lib/db");
  auth = await import("../lib/auth");
  lt = await import("../lib/login-throttle");
  la = await import("../lib/login-attempt");
  dc = await import("../lib/device-cookie");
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
  la.attemptLogin({ username, password, ip, deviceCookie, now });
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
  assert.equal((await row("acct:alice")).blocked_until, null);
  const fifth = await login("alice", "nope", at(t0, 4000));
  assert.deepEqual(fifth, { ok: false, status: 401, error: la.WRONG_CREDENTIALS });   // the attempt that triggers the block still reads "wrong"
  const blocked = await login("alice", PW, at(t0, 14_000));
  assert.equal(blocked.ok, false);
  assert.equal(!blocked.ok && blocked.status, 429);
  assert.equal(!blocked.ok && blocked.status === 429 && blocked.retryAfterSec, 50);
  assert.match(!blocked.ok ? blocked.error : "", /دقيقة/);
  assert.equal((await row("acct:alice")).failures, 5, "blocked attempts are not counted");
  const ok = await login("alice", PW, at(t0, 64_001));
  assert.equal(ok.ok, true);
  assert.equal(await row("acct:alice"), undefined, "success clears the account bucket");
});

test("backoff doubles after each expiry and caps at 15 min", async () => {
  const t0 = Date.UTC(2026, 1, 2, 9);
  let now = t0;
  for (let i = 0; i < 4; i++) await login("bob", "nope", at(now += 1000, 0));
  const waits: number[] = [];
  for (let i = 0; i < 6; i++) {
    await login("bob", "nope", at(now += 1000, 0));
    const until = (await row("acct:bob")).blocked_until as Date;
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
  assert.equal((await row("acct:alice")).failures, 3, "device failures do not touch the account bucket");
  assert.equal((r => !r.ok && r.status)(await login("alice", PW, at(t0, 9000), "192.168.3.10", cookie)), 429);
  const viaAccount = await login("alice", PW, at(t0, 10_000));      // no cookie: account bucket (3) is not blocked
  assert.ok(viaAccount.ok);
  assert.equal(await row("acct:alice"), undefined);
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
  assert.deepEqual(keys, ["acct:erin"]);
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
  assert.equal((await row("acct:dave")).failures, 5, "the two blocked attempts were neither counted nor logged");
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
  for (const key of ["acct:carol", `dev:${"a".repeat(32)}:${id}`, `confirm:${id}`, "acct:alice", `confirm:${users.alice.id}`, "ip:192.168.3.1"])
    await lt.recordFailure([{ key, policy: lt.ACCOUNT_POLICY }], now);
  assert.equal(await lt.clearLoginThrottle("  Carol "), 3);
  const keys = (await db.db.query(`select key from auth_throttle order by key`)).rows.map((r) => r.key);
  assert.deepEqual(keys, ["acct:alice", `confirm:${users.alice.id}`, "ip:192.168.3.1"]);
  assert.equal(await lt.clearLoginThrottle("nobody"), 0);
});

test("waitText: Arabic minute forms", () => {
  assert.deepEqual([30, 60, 61, 120, 180, 600, 660, 900].map(lt.waitText), ["دقيقة", "دقيقة", "دقيقتين", "دقيقتين", "3 دقائق", "10 دقائق", "11 دقيقة", "15 دقيقة"]);
});
