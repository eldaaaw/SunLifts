import { after, before, beforeEach, test, inDefaultTenant, runtimeUrl, useDefaultTenant } from "./helpers/tenant";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Pool } from "pg";

// Staff management (Phase 4B.2): who may manage whom, temporary passwords, unlocking a login.
// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.STAFF_TEST_DATABASE_URL;
if (!url || !/^elevator_staff_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set STAFF_TEST_DATABASE_URL to a dedicated elevator_staff_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production

let db: typeof import("../lib/db");
let auth: typeof import("../lib/auth");
let admin: typeof import("../lib/admin");
let lt: typeof import("../lib/login-throttle");
let T: string;
const setup = new Pool({ connectionString: url });
const PW = "Staff-Pass-123";
const ids: Record<string, string> = {};
let adminRole: string, managerRole: string, staffRole: string;
type Actor = { id: string; isAdmin: boolean };
let BOSS: Actor, MANAGER: Actor;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  T = await useDefaultTenant(setup);
  await inDefaultTenant(async () => {
    db = await import("../lib/db");
    auth = await import("../lib/auth");
    admin = await import("../lib/admin");
    lt = await import("../lib/login-throttle");
    adminRole = (await db.db.query(`select id from roles where is_admin`)).rows[0].id;
    staffRole = (await db.db.query(`select id from roles where not is_admin order by cardinality(permissions) limit 1`)).rows[0].id;
    managerRole = (await db.db.query(`insert into roles (name, permissions) values ('مشرف', '{users.manage,team.view}') returning id`)).rows[0].id;
    const hash = await auth.hashPassword(PW);
    for (const [name, role] of [["boss", adminRole], ["boss2", adminRole], ["manager", managerRole], ["staff", staffRole], ["other", staffRole]] as const)
      ids[name] = (await db.db.query(`insert into users (username, display_name, password_hash, role_id) values ($1, $1, $2, $3) returning id`, [name, hash, role])).rows[0].id;
  });
  BOSS = { id: ids.boss, isAdmin: true };
  MANAGER = { id: ids.manager, isAdmin: false };
});
beforeEach(async () => { await setup.query("truncate auth_throttle"); });
after(async () => { await setup.end(); await db?.endPool(); });

const forbidden = { status: 403 };
const flag = async (id: string) => (await db.db.query(`select must_change_password from users where id = $1`, [id])).rows[0].must_change_password as boolean;
const sessions = async (id: string) => (await setup.query(`select token_hash from sessions where user_id = $1 order by created_at`, [id])).rows.map((r) => r.token_hash as string);

test("a manager without the admin role cannot grant it, nor edit, reset, suspend, delete or unlock an admin", async () => {
  await assert.rejects(admin.createUser({ username: "sneaky", displayName: "s", password: PW, roleId: adminRole }, MANAGER), { status: 403, message: admin.ADMIN_ONLY_ADMINS });
  await assert.rejects(admin.updateUser(ids.staff, MANAGER, { roleId: adminRole }), forbidden);
  await assert.rejects(admin.updateUser(ids.manager, MANAGER, { roleId: adminRole }), forbidden, "not even for themselves");
  for (const p of [{ password: "Takeover-123" }, { displayName: "x" }, { active: false }, { phone: "0501234567" }])
    await assert.rejects(admin.updateUser(ids.boss, MANAGER, p), forbidden, JSON.stringify(p));
  await assert.rejects(admin.deleteUser(ids.boss, MANAGER), forbidden);
  await assert.rejects(admin.unlockUser(ids.boss, MANAGER), forbidden);
  assert.equal(await auth.verifyPassword(PW, (await db.db.query(`select password_hash from users where id = $1`, [ids.boss])).rows[0].password_hash), true, "admin password unchanged");
  assert.equal((await db.db.query(`select role_id from users where id = $1`, [ids.manager])).rows[0].role_id, managerRole);
});

test("a manager still manages ordinary staff", async () => {
  const id = await admin.createUser({ username: "newbie", displayName: "n", password: PW }, MANAGER);
  try {
    await admin.updateUser(id, MANAGER, { displayName: "Newbie", phone: "0559990000", roleId: staffRole });
    await admin.updateUser(id, MANAGER, { active: false });
    await admin.updateUser(id, MANAGER, { active: true, password: "Reset-Pass-99" });
    assert.equal((await admin.unlockUser(id, MANAGER)).cleared, 0);
  } finally { await admin.deleteUser(id, MANAGER); }
});

test("roles and permissions are managed by admins only (a manager cannot raise their own role)", async () => {
  await assert.rejects(admin.createRole("x", ["users.manage"], MANAGER), { status: 403, message: admin.ADMIN_ONLY_ROLES });
  await assert.rejects(admin.updateRole(managerRole, "مشرف", ["users.manage", "payments.manage", "dashboard.financial"], MANAGER), forbidden);
  await assert.rejects(admin.deleteRole(staffRole, MANAGER), forbidden);
  assert.deepEqual((await db.db.query(`select permissions from roles where id = $1`, [managerRole])).rows[0].permissions, ["users.manage", "team.view"]);
  const r = await admin.createRole("مؤقت", ["team.view"], BOSS);
  await admin.updateRole(r, "مؤقت", ["team.view", "visits.view"], BOSS);
  await admin.deleteRole(r, BOSS);
});

test("an admin keeps full control, and the last-admin guard still holds", async () => {
  await admin.updateUser(ids.staff, BOSS, { roleId: adminRole });
  await admin.updateUser(ids.staff, BOSS, { roleId: staffRole });
  await admin.updateUser(ids.boss2, BOSS, { active: false });
  try {
    await assert.rejects(admin.updateUser(ids.boss, { id: ids.boss2, isAdmin: true }, { active: false }), { status: 409 });
  } finally { await admin.updateUser(ids.boss2, BOSS, { active: true }); }
});

test("temporary passwords: set when someone else sets the password, cleared only by the owner's own change", async () => {
  const id = await admin.createUser({ username: "temp", displayName: "t", password: PW }, BOSS);
  try {
    assert.equal(await flag(id), true, "a new account starts with a temporary password");
    const s1 = (await auth.createSession(id)).cookieValue, s2 = (await auth.createSession(id)).cookieValue;
    assert.equal((await auth.userFromCookie(s1))?.mustChangePassword, true);
    await assert.rejects(admin.changeOwnPassword(id, "wrong-pass-1", "Mine-Pass-123"), { status: 400 });
    await assert.rejects(admin.changeOwnPassword(id, PW, PW), { status: 400 }, "must differ");
    await assert.rejects(admin.changeOwnPassword(id, PW, "short"), { status: 400 });
    await admin.changeOwnPassword(id, PW, "Mine-Pass-123", (await auth.sessionHash(s1))!);
    assert.equal(await flag(id), false);
    assert.deepEqual(await sessions(id), [(await auth.sessionHash(s1))!], "other sessions end, the current one stays");
    assert.equal(await auth.userFromCookie(s2), null);
    assert.equal((await auth.userFromCookie(s1))?.mustChangePassword, false);

    await admin.updateUser(id, BOSS, { password: "Reset-Pass-123" });
    assert.equal(await flag(id), true, "an admin reset makes it temporary again");
    assert.deepEqual(await sessions(id), [], "and signs the user out everywhere");
    await admin.updateUser(id, { id, isAdmin: false }, { password: "Own-Pass-1234" });
    assert.equal(await flag(id), false, "setting your own password is not temporary");
  } finally { await admin.deleteUser(id, BOSS); }
});

test("unlock clears that user's buckets in this company only", async () => {
  const now = new Date();
  for (const key of [lt.throttleKey.account(T, "staff"), `confirm:${ids.staff}`, lt.throttleKey.account(T, "other"), lt.throttleKey.account("00000000-0000-4000-8000-000000000009", "staff")])
    await lt.recordFailure([{ key, policy: lt.ACCOUNT_POLICY }], now);
  assert.deepEqual(await admin.unlockUser(ids.staff, MANAGER), { username: "staff", cleared: 2 });
  const left = (await setup.query(`select key from auth_throttle order by key`)).rows.map((r) => r.key);
  assert.deepEqual(left, [lt.throttleKey.account("00000000-0000-4000-8000-000000000009", "staff"), lt.throttleKey.account(T, "other")].sort());
  assert.equal((await admin.unlockUser(ids.staff, MANAGER)).cleared, 0);
});

test("the user list carries phone, admin flag and the temporary-password flag", async () => {
  await db.db.query(`update users set phone = '0551112233', must_change_password = true where id = $1`, [ids.other]);
  try {
    const u = (await admin.listUsers()).find((x) => x.id === ids.other)!;
    assert.deepEqual([u.phone, u.isAdmin, u.mustChangePassword], ["0551112233", false, true]);
    assert.equal((await admin.listUsers()).find((x) => x.id === ids.boss)!.isAdmin, true);
  } finally { await db.db.query(`update users set phone = '', must_change_password = false where id = $1`, [ids.other]); }
});

/* ---------- 4B.4: first-run onboarding ---------- */

test("onboardingSteps: each step reflects its own data; staff needs someone besides the owner", async () => {
  const ob = await import("../lib/onboarding");
  const none = ob.onboardingSteps({ identityGaps: ["اسم المنشأة"], bankGaps: ["اسم البنك"], hasLogo: false, users: 1, linkShared: false });
  assert.deepEqual(none.map((s) => [s.key, s.done]), [["company", false], ["bank", false], ["logo", false], ["staff", false], ["link", false]]);
  assert.match(none[0].detail, /اسم المنشأة/);
  const all = ob.onboardingSteps({ identityGaps: [], bankGaps: [], hasLogo: true, users: 2, linkShared: true });
  assert.ok(all.every((s) => s.done));
  assert.deepEqual(all.map((s) => s.href), ["/admin#company", "/admin#company", "/admin#brand", "/admin#users", "/onboarding#link"]);
});

test("loadOnboarding: completion follows company data, logo, staff and the shared link; dismissing is remembered", async () => {
  const ob = await import("../lib/onboarding");
  let o = await ob.loadOnboarding();
  assert.equal(o.companyCode, "default");
  assert.deepEqual(o.steps.map((s) => [s.key, s.done]), [["company", false], ["bank", false], ["logo", false], ["staff", true], ["link", false]]);
  assert.deepEqual([o.done, o.total, o.complete, o.dismissed], [1, 5, false, false]);
  try {
    await db.db.query(`update company_settings set company_name = 'شركة اختبار للمصاعد', tax_legal_name = 'شركة اختبار', vat_number = '300000000000003', cr_number = '1010000000',
      bank_beneficiary = 'شركة اختبار', bank_name = 'بنك', bank_iban = 'SA0380000000608010167519', logo_url = '/api/brand/logo?v=abc'`);
    await ob.markLoginLinkShared();
    o = await ob.loadOnboarding();
    assert.deepEqual([o.done, o.complete], [5, true]);
    await ob.dismissOnboarding(true);
    o = await ob.loadOnboarding();
    assert.deepEqual([o.dismissed, o.steps.find((s) => s.key === "link")!.done], [true, true], "dismissing keeps the other saved flag");
    await ob.dismissOnboarding(false);
    assert.equal((await ob.loadOnboarding()).dismissed, false);
  } finally {
    await db.db.query(`update company_settings set company_name = '', tax_legal_name = '', vat_number = '', cr_number = '', bank_beneficiary = '', bank_name = '', bank_iban = '', logo_url = null`);
    await db.db.query(`delete from app_settings where key = 'onboarding'`);
  }
});
