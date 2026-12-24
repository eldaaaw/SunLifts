import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { inDefaultTenant, runtimeUrl, useDefaultTenant } from "./helpers/tenant";

// Password recovery and owner phone verification (Phase 4B.5).
// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.RECOVERY_TEST_DATABASE_URL;
if (!url || !/^elevator_recovery_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set RECOVERY_TEST_DATABASE_URL to a dedicated elevator_recovery_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production
process.env.NOTIFY_DRIVER = "log";
process.env.NOTIFY_LOG_QUIET = "true";

let db: typeof import("../lib/db");
let auth: typeof import("../lib/auth");
let rec: typeof import("../lib/recovery");
let notify: typeof import("../lib/notify");
let la: typeof import("../lib/login-attempt");
let lt: typeof import("../lib/login-throttle");
const setup = new Pool({ connectionString: url });
const PW = "Old-Pass-1234", NEW_PW = "New-Pass-5678";
let T: string, ACME: string;
const ids: Record<string, string> = {};
const H = 3_600_000;
let clock = Date.UTC(2026, 5, 1, 8);
const tick = () => new Date((clock += 2 * H));     // each test in its own two hours: per-hour buckets never overlap

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  T = await useDefaultTenant(setup);
  ACME = (await setup.query(`select create_tenant('acme', 'Acme') as id`)).rows[0].id;
  db = await import("../lib/db");
  auth = await import("../lib/auth");
  rec = await import("../lib/recovery");
  notify = await import("../lib/notify");
  la = await import("../lib/login-attempt");
  lt = await import("../lib/login-throttle");
  const hash = await auth.hashPassword(PW);
  const add = (tenant: string, key: string, username: string, phone: string, active = true, admin = false) => db.withTenant(tenant, async () => {
    ids[key] = (await db.db.query(`insert into users (username, display_name, password_hash, role_id, phone, active)
      select $1, $1, $2, id, $3, $4 from roles where is_admin = $5 order by name limit 1 returning id`, [username, hash, phone, active, admin])).rows[0].id;
  });
  await add(T, "alice", "alice", "0551110001", true, true);
  await add(T, "bob", "bob", "");
  await add(T, "carol", "carol", "0551110003", false);
  await add(ACME, "aliceAcme", "alice", "0551110002");
});
beforeEach(async () => { await setup.query("truncate auth_throttle"); process.env.NOTIFY_DRIVER = "log"; });
after(async () => { await setup.end(); await db?.endPool(); });

const sent = () => notify.devOutbox().length;
const lastCode = () => /(\d{6})/.exec(notify.devOutbox().at(-1)!.text)![1];
const ask = (company: string | null, identifier: string, now: Date, ip: string | null = "10.5.0.1") => rec.requestPasswordReset({ companyCode: company, identifier, ip, now });
const reset = (company: string | null, identifier: string, code: string, now: Date, password = NEW_PW, ip: string | null = "10.5.0.1") =>
  rec.resetPassword({ companyCode: company, identifier, code, password, ip, now });
const passwordIs = async (id: string, pw: string) => auth.verifyPassword(pw, (await setup.query(`select password_hash from users where id = $1`, [id])).rows[0].password_hash);
const restore = (id: string) => auth.hashPassword(PW).then((h) => setup.query(`update users set password_hash = $2 where id = $1`, [id, h]));

test("notifier: none unless configured; the log driver is refused in production; unknown drivers are ignored", () => {
  const env = { d: process.env.NOTIFY_DRIVER, n: process.env.NODE_ENV };
  const set = (k: string, v: string | undefined) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
  try {
    set("NOTIFY_DRIVER", undefined); assert.equal(notify.notifier(), null);
    set("NOTIFY_DRIVER", "log"); assert.equal(notify.notifier()?.name, "log");
    set("NODE_ENV", "production"); assert.equal(notify.notifier(), null, "verification codes must never go to a production log");
    set("NODE_ENV", env.n); set("NOTIFY_DRIVER", "carrier-pigeon"); assert.equal(notify.notifier(), null);
  } finally { set("NOTIFY_DRIVER", env.d); set("NODE_ENV", env.n); }
});

test("one reply for every request; only an active account with a phone gets a code, stored as a hash", async () => {
  const now = tick();
  const n0 = sent();
  const replies = [];
  for (const [c, who] of [["default", "alice"], ["default", "nobody"], ["default", "bob"], ["default", "carol"], ["no-such-co", "alice"], [null, "alice"], ["Bad Code!", "x"]] as const)
    replies.push(await ask(c, who, now));
  assert.ok(replies.every((r) => r.ok && r.message === rec.UNIFORM_SENT), JSON.stringify(replies));
  assert.equal(sent() - n0, 1, "only alice@default (no code is a blank code when two companies exist)");
  assert.equal(notify.devOutbox().at(-1)!.to, "0551110001");
  const code = lastCode();
  const rows = (await setup.query(`select tenant_id, user_id, purpose, code_hash, attempts, used_at from verification_codes`)).rows;
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].tenant_id, rows[0].user_id, rows[0].purpose, rows[0].attempts, rows[0].used_at], [T, ids.alice, "password_reset", 0, null]);
  assert.ok(/^[0-9a-f]{64}$/.test(rows[0].code_hash) && !rows[0].code_hash.includes(code), "only an HMAC is stored");
});

test("a correct code sets the password once, ends every session, clears the temporary flag and the login lock", async () => {
  const now = tick();
  await db.withTenant(T, async () => { await auth.createSession(ids.alice); await auth.createSession(ids.alice); });
  await setup.query(`update users set must_change_password = true where id = $1`, [ids.alice]);
  await lt.recordFailure([{ key: lt.throttleKey.account(T, "alice"), policy: lt.ACCOUNT_POLICY }], now);
  await ask("default", "+966 55 111 0001", now);                     // by phone, any format
  const code = lastCode();
  const wrong = code === "000000" ? "111111" : "000000";
  assert.deepEqual(await reset("default", "alice", wrong, now), { ok: false, status: 400, error: rec.WRONG_CODE });
  assert.deepEqual(await reset("default", "alice", code, now, "short"), { ok: false, status: 400, error: "كلمة المرور 8 أحرف على الأقل" });
  assert.deepEqual(await reset("default", "ALICE", code, now), { ok: true });
  try {
    assert.equal(await passwordIs(ids.alice, NEW_PW), true);
    assert.equal((await setup.query(`select must_change_password from users where id = $1`, [ids.alice])).rows[0].must_change_password, false);
    assert.equal(Number((await setup.query(`select count(*) from sessions where user_id = $1`, [ids.alice])).rows[0].count), 0);
    assert.equal((await setup.query(`select 1 from auth_throttle where key = $1`, [lt.throttleKey.account(T, "alice")])).rowCount, 0);
    assert.equal((await reset("default", "alice", code, now, "Another-Pass-1")).ok, false, "single use");
    assert.equal((await la.loginToCompany({ companyCode: "default", identifier: "alice", password: PW, ip: null, now })).ok, false);
    assert.equal((await la.loginToCompany({ companyCode: "default", identifier: "alice", password: NEW_PW, ip: null, now })).ok, true);
    assert.equal((await setup.query(`select action from audit_log where tenant_id = $1 and action like 'password.reset%' order by id`, [T])).rows.map((r) => r.action).join(","),
      "password.reset_requested,password.reset_requested,password.reset");
  } finally { await restore(ids.alice); }
});

test("five wrong codes burn it; an expired code fails; a new request replaces the previous code", async () => {
  let now = tick();
  await ask("default", "alice", now);
  const code = lastCode();
  for (let i = 0; i < rec.MAX_CODE_ATTEMPTS; i++) await reset("default", "alice", String((Number(code) + 1 + i) % 1_000_000).padStart(6, "0"), now);
  assert.equal((await reset("default", "alice", code, now)).ok, false, "burned after 5 attempts");

  now = tick();
  await ask("default", "alice", now);
  assert.equal((await reset("default", "alice", lastCode(), new Date(now.getTime() + rec.CODE_TTL_MS + 1))).ok, false, "expired");

  now = tick();
  await ask("default", "alice", now); const first = lastCode();
  await ask("default", "alice", now); const second = lastCode();
  if (first !== second) assert.equal((await reset("default", "alice", first, now)).ok, false, "replaced");
  assert.equal((await reset("default", "alice", second, now)).ok, true);
  await restore(ids.alice);
});

test("codes are bound to their company: acme's code cannot reset alice in another company", async () => {
  const now = tick();
  await ask("acme", "alice", now);
  assert.equal(notify.devOutbox().at(-1)!.to, "0551110002");
  const code = lastCode();
  assert.equal((await reset("default", "alice", code, now)).ok, false);
  assert.equal(await passwordIs(ids.alice, PW), true);
  assert.equal((await reset("acme", "alice", code, now)).ok, true);
  assert.equal(await passwordIs(ids.aliceAcme, NEW_PW), true);
  await restore(ids.aliceAcme);
});

test("limits: 3 codes per account per hour (silently), 10 requests per IP per hour, 30 bad codes per IP per 15 minutes", async () => {
  const now = tick();
  const n0 = sent();
  for (let i = 0; i < 4; i++) assert.equal((await ask("default", "alice", now, `10.6.0.${i}`)).ok, true);
  assert.equal(sent() - n0, 3, "the 4th request in an hour sends nothing, with the same reply");

  for (let i = 0; i < 10; i++) await ask("default", "nobody", now, "10.6.1.1");
  const ipBlocked = await ask("default", "alice", now, "10.6.1.1");
  assert.equal(!ipBlocked.ok && ipBlocked.status, 429);

  for (let i = 0; i < 30; i++) await reset("default", "nobody", "123456", now, NEW_PW, "10.6.2.1");
  const verifyBlocked = await reset("default", "alice", "123456", now, NEW_PW, "10.6.2.1");
  assert.equal(!verifyBlocked.ok && verifyBlocked.status, 429);
});

test("without a delivery channel recovery is unavailable (503), never a silent success", async () => {
  delete process.env.NOTIFY_DRIVER;
  assert.deepEqual(await ask("default", "alice", tick()), { ok: false, status: 503, error: rec.RECOVERY_UNAVAILABLE });
  assert.equal((await reset("default", "alice", "123456", tick())).ok, false);
  assert.equal(notify.messagingAvailable(), false);
});

test("owner phone verification: only for self-signed-up companies; a correct code stamps tenants.verified_at", async () => {
  await setup.query(`update tenants set created_via = 'signup', verified_at = null where id = $1`, [T]);
  const me = { id: ids.alice, username: "alice" };
  await inDefaultTenant(async () => {
    assert.equal(await rec.needsPhoneVerification(), true);
    const now = tick();
    const r = await rec.requestPhoneVerification(me, now);
    assert.deepEqual(r, { ok: true, to: "055*****01" });
    const code = lastCode();
    assert.equal(await rec.confirmPhoneVerification(me, code === "000000" ? "111111" : "000000", now), false);
    assert.equal(await rec.confirmPhoneVerification(me, code, now), true);
    assert.equal(await rec.needsPhoneVerification(), false);
    assert.deepEqual(await rec.requestPhoneVerification({ id: ids.bob, username: "bob" }, now), { ok: false, status: 400, error: "أضف رقم جوالك من «الإدارة» أولاً" });
  });
  assert.ok((await setup.query(`select verified_at from tenants where id = $1`, [T])).rows[0].verified_at instanceof Date);
  assert.equal((await setup.query(`select verified_at from tenants where id = $1`, [ACME])).rows[0].verified_at, null, "only the bound company");
  const f = (await setup.query(`select p.prosecdef, p.proconfig, has_function_privilege('elevator_app', p.oid, 'execute') as app,
      exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0) as public_exec from pg_proc p where p.proname = 'mark_tenant_verified'`)).rows[0];
  assert.deepEqual([f.prosecdef, f.proconfig, f.app, f.public_exec], [true, ["search_path=public, pg_temp"], true, false]);
  await setup.query(`update tenants set created_via = 'operator' where id = $1`, [T]);
  await inDefaultTenant(async () => assert.equal(await rec.needsPhoneVerification(), false, "operator-created companies are not nagged"));
});

test("verification_codes is global (no RLS) and its rows go with their user", async () => {
  const now = tick();
  await ask("acme", "alice", now);
  const n = async () => Number((await setup.query(`select count(*) from verification_codes where user_id = $1`, [ids.aliceAcme])).rows[0].count);
  assert.ok((await n()) > 0);
  const tmp = await db.withTenant(ACME, async () => (await db.db.query(`insert into users (username, display_name, password_hash, role_id, phone)
    select 'temp', 't', 'x', id, '0551110099' from roles where not is_admin limit 1 returning id`)).rows[0].id as string);
  await ask("acme", "temp", now);
  const codes = async () => Number((await setup.query(`select count(*) from verification_codes where user_id = $1`, [tmp])).rows[0].count);
  assert.equal(await codes(), 1);
  await db.withTenant(ACME, () => db.db.query(`delete from users where id = $1`, [tmp]));
  assert.equal(await codes(), 0, "deleting the user deletes its codes (composite FK, cascade)");
  assert.equal((await setup.query(`select relrowsecurity from pg_class where relname = 'verification_codes'`)).rows[0].relrowsecurity, false);
});
