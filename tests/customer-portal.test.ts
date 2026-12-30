import { after, before, beforeEach, test, runtimeUrl, useDefaultTenant, inDefaultTenant } from "./helpers/tenant";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { NextRequest } from "next/server";
import type { SessionUser } from "../lib/permissions";
import type { PortalMe } from "../lib/portal-types";

// Customer / building-owner portal (migration 011): invites, separate session boundary, building scope, finance gate, breakdowns.
// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.PORTAL_TEST_DATABASE_URL;
if (!url || !/^elevator_portal_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set PORTAL_TEST_DATABASE_URL to a dedicated elevator_portal_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production
process.env.SESSION_SECRET ||= "portal-suite-session-secret-0123456789abcdef0123456789abcdef";

let db: typeof import("../lib/db");
let auth: typeof import("../lib/portal-auth");
let admin: typeof import("../lib/portal-admin");
let data: typeof import("../lib/portal-data");
let cookie: typeof import("../lib/session-cookie");
let mw: typeof import("../middleware");
let clients: typeof import("../lib/clients");
let aging: typeof import("../lib/aging");
const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
const q = (sql: string, p: unknown[] = []) => db.db.query(sql, p);
const one = async (sql: string, p: unknown[] = []) => (await q(sql, p)).rows[0];
const n = async (sql: string, p: unknown[] = []) => (await one(`select count(*)::int as n from ${sql}`, p)).n as number;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());
const shift = (days: number) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const status = (s: number) => ({ status: s });
const png = readFileSync("tests/fixtures/sample-logo.png");
const PW = "Portal-9317-ok", PHONE = "0551234567";
let DEF: string, OTHER: string, slug: string, client: string, A: string, B: string, eA: string, eB: string, boss: SessionUser, clerk: SessionUser, watcher: string;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  DEF = await useDefaultTenant(setup);
  OTHER = (await setup.query(`select create_tenant('other', 'منشأة أخرى') as id`)).rows[0].id;
  slug = "default";
  db = await import("../lib/db"); auth = await import("../lib/portal-auth"); admin = await import("../lib/portal-admin"); data = await import("../lib/portal-data");
  cookie = await import("../lib/session-cookie"); mw = await import("../middleware"); clients = await import("../lib/clients"); aging = await import("../lib/aging");
  await inDefaultTenant(async () => {
    const role = async (name: string, perms: string) => (await one(`insert into roles (name, permissions) values ($1, $2::text[]) returning id`, [name, perms])).id as string;
    const user = async (name: string, r: string) => (await one(`insert into users (username, display_name, password_hash, role_id) values ($1, $1, 'x', $2) returning id`, [name, r])).id as string;
    const su = (id: string, isAdmin: boolean, permissions: string[]): SessionUser => ({ id, username: "u", displayName: "u", roleId: "", roleName: "", isAdmin, permissions });
    boss = su(await user("المدير", (await one(`select id from roles where is_admin limit 1`)).id), true, []);
    clerk = su(await user("كاتب", await role("كاتب اختبار", "{clients.manage,portal.manage}")), false, ["clients.manage", "portal.manage"]);
    watcher = await user("متابع", await role("متابع اختبار", "{tickets.view}"));
  });
});
beforeEach(async () => {
  await setup.query("update tenants set status = 'active'");
  await setup.query("truncate documents, clients, user_notifications, auth_throttle, audit_log cascade; truncate stored_files, storage_gc");   // cleanup is an admin action
  client = (await one(`insert into clients (name, phone) values ('عميل الاختبار', '0551112222') returning id`)).id;
  [A, eA] = await building(client, "برج أ"); [B, eB] = await building(client, "برج ب");
});
after(async () => { await setup.end(); await db?.endPool(); });

async function building(c: string, label: string): Promise<[string, string]> {
  const b = (await one(`insert into buildings (client_id, name, label) values ($1, 'العزيزية', $2) returning id`, [c, label])).id;
  return [b, (await one(`insert into elevators (building_id, name_or_number) values ($1, 'مصعد 1') returning id`, [b])).id];
}
const invite = (o: { buildingIds?: string[]; canViewFinance?: boolean; phone?: string; client?: string } = {}, by = boss) =>
  admin.invitePortalUser(o.client ?? client, { name: "أبو خالد", phone: o.phone ?? PHONE, buildingIds: o.buildingIds ?? [A], canViewFinance: o.canViewFinance ?? false }, by);
async function member(o: Parameters<typeof invite>[0] = {}): Promise<{ me: PortalMe; cookie: string; token: string }> {
  const { token } = await invite(o), c = (await auth.acceptInvite(token, PW)).cookie;
  return { me: (await auth.portalFromCookie(c))!, cookie: c, token };
}
/** bypasses the staff API: the user keeps a session but has no buildings */
const grantless = (id: string) => q(`delete from portal_building_access where portal_user_id = $1`, [id]);
let seq = 0;
async function doc(o: { kind?: "contract" | "quote"; elevators?: string[]; meta?: object; client?: string; amount?: number } = {}) {
  const id = randomUUID(), kind = o.kind ?? "contract";
  await q(`insert into documents (id, root_id, doc_type, status, serial_number, client_id, title, project_location, issue_date, vat_rate, subtotal, vat_amount, total, internal_name, meta)
           values ($1, $1, $2, 'confirmed', $3, $4, 'وثيقة', 'م', $5, 15, 1000, 150, 1150, 'اسم داخلي سري', $6::jsonb)`, [id, kind, `D-${++seq}`, o.client ?? client, shift(-60), JSON.stringify({ startDate: shift(-60), endDate: shift(300), ...o.meta })]);
  if (kind === "contract") await q(`insert into contract_tracking (root_id) values ($1)`, [id]); else await q(`insert into quote_tracking (root_id, status) values ($1, 'approved')`, [id]);
  for (const e of o.elevators ?? []) await q(`insert into contract_elevators_link (contract_root_id, elevator_id) values ($1, $2)`, [id, e]);
  if (kind === "contract") await q(`insert into invoices (client_id, contract_root_id, amount, vat_rate, due_date) values ($1, $2, $3, 15, $4)`, [o.client ?? client, id, o.amount ?? 1150, shift(-10)]);
  return { id, serial: `D-${seq}` };
}
/** a completed (or other) visit with one failed item + photo per elevator, and a signature */
async function visit(target: { building?: string; elevator?: string; contract?: string }, elevators: (string | null)[], state = "completed") {
  const s = (await one(`insert into pm_schedules (title, building_id, elevator_id, contract_root_id, frequency, start_date, checklist, notes) values ('صيانة', $1, $2, $3, 'monthly', $4, '["بند"]', 'ملاحظة جدول داخلية') returning id`,
    [target.building ?? null, target.elevator ?? null, target.contract ?? null, today])).id;
  await setup.query(`alter table pm_visits drop constraint if exists pm_visits_scheduled_date_check`);
  const id = (await one(`insert into pm_visits (schedule_id, title, site_name, due_date, scheduled_date) values ($1, 'صيانة', 'موقع كل المباني', $2, $2) returning id`, [s, today])).id as string;
  const photos: string[] = []; let signature = "";
  if (state !== "scheduled") {
    await q(`update pm_visits set status = 'in_progress', started_at = now() where id = $1`, [id]);
    const { sha256, storage } = await import("../lib/storage");
    const file = async (item: string | null, kind: string) => { const key = `pm/${id}/${randomUUID()}.png`; await storage.put(key, "image/png", png); return (await one(`insert into pm_visit_attachments (visit_id, item_id, kind, mime, size, sha256, storage_key) values ($1, $2, $3, 'image/png', $5, $6, $4) returning id`, [id, item, kind, key, png.length, sha256(png)])).id as string; };
    for (const [i, e] of elevators.entries()) {
      const item = (await one(`insert into pm_visit_items (visit_id, elevator_id, elevator_label, label, position, result, note) values ($1, $2, $3, 'بند', $4, 'fail', $5) returning id`, [id, e, `مصعد ${i}`, i, `ملاحظة ${i}`])).id;
      photos.push(await file(item, "photo"));
    }
    signature = await file(null, "signature");
    if (state === "completed") await q(`update pm_visits set status = 'completed', completed_at = now(), technician_name = 'فني', notes = 'ملاحظة عامة', signoff_name = 'المستلم' where id = $1`, [id]);
  }
  return { id, photos, signature };
}

/* ---------- schema & isolation ---------- */
test("new tables: tenant_id default, forced RLS, isolation policy, composite foreign keys; scope functions run as the caller", async () => {
  for (const t of ["portal_users", "portal_building_access", "portal_sessions"]) {
    assert.deepEqual((await setup.query(`select relrowsecurity, relforcerowsecurity from pg_class where oid = $1::regclass`, [t])).rows[0], { relrowsecurity: true, relforcerowsecurity: true }, t);
    assert.equal((await setup.query(`select 1 from pg_policies where tablename = $1 and policyname = 'tenant_isolation'`, [t])).rowCount, 1, t);
    assert.match((await setup.query(`select column_default d from information_schema.columns where table_name = $1 and column_name = 'tenant_id'`, [t])).rows[0].d, /insert_tenant_id/);
    assert.deepEqual((await setup.query(`select conname from pg_constraint where conrelid = $1::regclass and contype = 'f' and array_length(conkey, 1) = 1 and confrelid <> 'tenants'::regclass`, [t])).rows, [], t);
  }
  assert.deepEqual((await setup.query(`select proname from pg_proc where proname like 'portal\\_%' and prosecdef`)).rows, []);
});

test("another company sees no portal user, grant or session and cannot manage them", async () => {
  const { me } = await member();
  await db.withTenant(OTHER, async () => {
    for (const t of ["portal_users", "portal_building_access", "portal_sessions"]) assert.equal(await n(t), 0, t);
    assert.deepEqual((await q(`select * from portal_building_ids($1)`, [me.id])).rows, []);
    await assert.rejects(admin.revokePortalUser(me.id), status(404));
    await assert.rejects(admin.reinvitePortalUser(me.id, boss), status(404));
    await assert.rejects(q(`insert into portal_building_access (portal_user_id, building_id) values ($1, $2)`, [me.id, A]), { code: "23503" });
    await assert.rejects(q(`insert into portal_users (tenant_id, client_id, name, phone) values ($1, $2, 'x', '0550000009')`, [DEF, client]), { code: "42501" });
  });
});

/* ---------- invites ---------- */
test("an invite needs buildings of that same client, a Saudi mobile, and a phone new to the portal", async () => {
  const c2 = (await one(`insert into clients (name) values ('آخر') returning id`)).id, [X] = await building(c2, "غريب");
  await assert.rejects(invite({ buildingIds: [A, X] }), status(400));
  assert.equal(await n("portal_users"), 0, "nothing half-saved");
  await assert.rejects(invite({ phone: "12345" }), status(400));
  await assert.rejects(invite({ client: randomUUID() }), status(404));
  await invite({ phone: "+966551234567" });
  assert.equal((await one(`select phone from portal_users`)).phone, PHONE);
  await assert.rejects(invite(), status(409));
  const { portalInviteSchema } = await import("../lib/portal-types");
  assert.equal(portalInviteSchema.safeParse({ name: "س", phone: PHONE, buildingIds: [] }).success, false);
});

test("the invite link is single-use, stored only as a hash, expires, and signs in", async () => {
  const { id, token } = await invite();
  assert.ok(!JSON.stringify(await one(`select * from portal_users where id = $1`, [id])).includes(token.split(".")[1]));
  assert.equal((await auth.readInvite(token))?.name, "أبو خالد");
  await assert.rejects(auth.acceptInvite(token, "short"), status(400));
  const { cookie: c, code } = await auth.acceptInvite(token, PW);
  assert.equal(code, slug); assert.equal((await auth.portalFromCookie(c))?.id, id);
  assert.equal(await auth.readInvite(token), null);
  await assert.rejects(auth.acceptInvite(token, PW), status(404));
  const b = await invite({ phone: "0550000002" });
  await q(`update portal_users set invite_expires_at = now() - interval '1 minute' where id = $1`, [b.id]);
  assert.equal(await auth.readInvite(b.token), null);
  await assert.rejects(auth.acceptInvite(b.token, PW), status(404));
  assert.equal((await admin.listPortalUsers(client)).find((u) => u.id === b.id)?.status, "expired");
  // the same random part under another company's id is not an invite
  assert.equal(await auth.readInvite(`${OTHER}.${(await invite({ phone: "0550000003" })).token.split(".")[1]}`), null);
});

test("two people opening the same link at once: exactly one account password is set", async () => {
  const { token } = await invite();
  const r = await Promise.allSettled([auth.acceptInvite(token, PW), auth.acceptInvite(token, "Another-pass-1")]);
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 1);
});

test("revoke ends sessions, password and invite at once; a new invite restores access and kills the old link", async () => {
  const { me, cookie: c } = await member();
  const pending = await admin.reinvitePortalUser(me.id, boss);
  assert.ok(await auth.portalFromCookie(c), "a re-invite alone does not sign the user out");
  await admin.revokePortalUser(me.id);
  assert.equal(await auth.portalFromCookie(c), null);
  assert.equal(await auth.readInvite(pending.token), null);
  assert.equal((await auth.portalLogin({ companyCode: slug, phone: PHONE, password: PW, ip: null })).ok, false);
  assert.deepEqual((await q(`select * from portal_building_ids($1)`, [me.id])).rows, []);
  const again = await admin.reinvitePortalUser(me.id, boss), newer = await admin.reinvitePortalUser(me.id, boss);
  assert.equal(await auth.readInvite(again.token), null, "only the newest link works");
  assert.ok((await auth.acceptInvite(newer.token, "New-pass-2024")).cookie);
  assert.equal(await n(`portal_building_access where portal_user_id = $1`, [me.id]), 1);
});

test("without the finance permission staff cannot grant finance, widen it, or take a link to such an account", async () => {
  await assert.rejects(invite({ canViewFinance: true }, clerk), status(403));
  const { id } = await invite({}, clerk);
  await assert.rejects(admin.updatePortalUser(id, { name: "س", buildingIds: [A], canViewFinance: true }, clerk), status(403));
  await admin.updatePortalUser(id, { name: "س", buildingIds: [A], canViewFinance: true }, boss);
  await assert.rejects(admin.reinvitePortalUser(id, clerk), status(403));
  await assert.rejects(admin.updatePortalUser(id, { name: "س", buildingIds: [A, B], canViewFinance: true }, clerk), status(403));
  await admin.updatePortalUser(id, { name: "س", buildingIds: [A], canViewFinance: false }, clerk);
});

/* ---------- session boundary ---------- */
const go = (path: string, cookies: Record<string, string> = {}, init: { method?: string; headers?: Record<string, string> } = {}) =>
  mw.middleware(new NextRequest(`http://app.test${path}`, { method: init.method, headers: { host: "app.test", ...init.headers, cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") } }));
const passed = (r: Response) => r.headers.get("x-middleware-next") === "1";

test("a portal cookie opens only /portal and a staff cookie never opens it", async () => {
  const { cookie: portal } = await member(), staff = await cookie.signSid("a".repeat(64)), sid = portal.slice(0, portal.lastIndexOf("."));
  assert.ok(passed(await go("/portal", { [cookie.PORTAL_COOKIE]: portal })));
  for (const p of ["/", "/dashboard", "/clients", "/pm", "/finance/aging", "/print/statement/x"]) assert.equal((await go(p, { [cookie.PORTAL_COOKIE]: portal })).status, 307, p);
  for (const p of ["/api/clients", "/api/pm/attachments/x", "/api/finance/aging", "/portal-x/api"]) assert.ok(!passed(await go(p, { [cookie.PORTAL_COOKIE]: portal })), p);
  // the value of one cookie under the other's name
  assert.ok(!passed(await go("/dashboard", { [cookie.COOKIE_NAME]: portal })));
  assert.ok(!passed(await go("/portal", { [cookie.PORTAL_COOKIE]: staff, [cookie.COOKIE_NAME]: staff })));
  assert.equal(await cookie.verifySigned(portal), null);
  assert.equal(await auth.portalFromCookie(await cookie.signSid(sid)), null);
  assert.equal((await go("/portal/api/statement", { [cookie.COOKIE_NAME]: staff })).status, 401);
  assert.match((await go("/portal/pm", { [cookie.COOKIE_NAME]: staff })).headers.get("location")!, /\/portal\/login$/);
  assert.ok(!passed(await go("/portal", {}, { headers: { "x-internal-key": await cookie.internalKey() } })));
  assert.equal((await go("/portal/api/breakdowns", { [cookie.PORTAL_COOKIE]: portal }, { method: "POST", headers: { origin: "https://evil.test" } })).status, 403);
  for (const p of ["/portal/login", "/portal/invite/x"]) assert.ok(passed(await go(p)), p);
  assert.equal(cookie.portalCookieOptions(true).path, "/portal");
});

test("a session is bound to its company, expires, and ends on sign-out", async () => {
  const { cookie: c } = await member(), sid = (await cookie.verifyPortalSigned(c))!;
  assert.equal(await auth.portalFromCookie(await cookie.signPortalSid(`${OTHER}.${sid.split(".")[1]}`)), null);
  assert.equal(await auth.portalFromCookie(c.slice(0, -2) + "00"), null);
  assert.ok(await db.withTenant(OTHER, () => auth.portalFromCookie(c)), "the cookie decides the company, not the request");
  await q(`update portal_sessions set expires_at = now() - interval '1 second'`);
  assert.equal(await auth.portalFromCookie(c), null);
  const r = await auth.portalLogin({ companyCode: slug, phone: "٠٥٥١٢٣٤٥٦٧", password: PW, ip: null });
  assert.ok(r.ok); assert.ok(await auth.portalFromCookie(r.cookie));
  await auth.destroyPortalSession(r.cookie);
  assert.equal(await auth.portalFromCookie(r.cookie), null);
});

test("a suspended company blocks sessions, sign-in and invites", async () => {
  const { cookie: c } = await member(), { token } = await invite({ phone: "0550000002" });
  await setup.query(`update tenants set status = 'suspended' where id = $1`, [DEF]);
  await assert.rejects(auth.portalFromCookie(c), db.TenantSuspendedError);
  assert.equal(await auth.readInvite(token), null);
  await assert.rejects(auth.acceptInvite(token, PW), status(404));
  assert.deepEqual(await auth.portalLogin({ companyCode: slug, phone: PHONE, password: PW, ip: null }), { ok: false, status: 401, error: auth.PORTAL_WRONG });
  await setup.query(`update tenants set status = 'active' where id = $1`, [DEF]);
  assert.ok(await auth.portalFromCookie(c));
});

test("sign-in: one answer for every wrong input, throttled per account, separate from staff accounts", async () => {
  await member(); await invite({ phone: "0550000002" });
  const tryIt = (o: object) => auth.portalLogin({ companyCode: slug, phone: PHONE, password: PW, ip: null, ...o });
  for (const o of [{ password: "wrong-pass" }, { phone: "0550000008" }, { phone: "0550000002" }, { companyCode: "nope" }, { companyCode: "other" }, { phone: "المدير" }])
    assert.deepEqual(await tryIt(o), { ok: false, status: 401, error: auth.PORTAL_WRONG }, JSON.stringify(o));
  let last = await tryIt({ password: "wrong-pass" });
  for (let i = 0; i < 20 && !last.ok && last.status !== 429; i++) last = await tryIt({ password: "wrong-pass" });
  assert.equal(!last.ok && last.status, 429);
  assert.equal((await tryIt({})).ok, false, "even the right password waits");
  assert.ok((await n(`audit_log where action = 'portal.login.failed'`)) > 0);
  assert.equal(await n(`audit_log where action = 'portal.accept' and user_id is null`), 1);
});

/* ---------- building scope ---------- */
test("fail closed: a signed-in user without building grants sees nothing at all", async () => {
  const { me } = await member({ canViewFinance: true });
  await doc({ elevators: [eA] }); const v = await visit({ building: A }, [eA]);
  await q(`insert into tickets (client_id, client, location, description, receiver, elevator_id) values ($1, 'ع', 'م', 'عطل', 'س', $2)`, [client, eA]);
  assert.equal((await data.portalBuildings(me)).length, 1);
  await grantless(me.id);
  assert.deepEqual(await data.portalBuildings(me), []);
  assert.deepEqual(await data.portalVisits(me), { upcoming: [], done: [] });
  assert.deepEqual(await data.portalTickets(me), []);
  assert.deepEqual((await data.portalStatement(me)).lines, []);
  await assert.rejects(data.portalVisit(me, v.id), status(404));
  await assert.rejects(data.portalAttachment(me, v.photos[0]), status(404));
  await assert.rejects(data.createBreakdown(me, { elevatorId: eA, priority: "normal", description: "س" }), status(404));
});

test("only granted buildings are listed; a building moved to another client leaves the portal by itself", async () => {
  const { me } = await member();
  const [b, ...rest] = await data.portalBuildings(me);
  assert.equal(rest.length, 0); assert.equal(b.id, A); assert.deepEqual(b.elevators.map((e) => e.id), [eA]);
  const c2 = (await one(`insert into clients (name) values ('مالك جديد') returning id`)).id;
  await q(`insert into tickets (client_id, client, location, description, receiver, elevator_id, portal_user_id) values ($1, 'ع', 'م', 'نص المالك السابق', 'س', $2, $3)`, [client, eA, me.id]);
  await q(`update buildings set client_id = $2 where id = $1`, [A, c2]);
  assert.deepEqual(await data.portalBuildings(me), []);
  const next = await member({ client: c2, phone: "0550000002" });
  assert.deepEqual(await data.portalTickets(next.me), [], "the previous owner's reports do not travel with the building");
});

test("PM: a fully granted visit shows results, photos, signature and report; another building's visit does not exist", async () => {
  const { me } = await member(), mine = await visit({ building: A }, [eA]), theirs = await visit({ elevator: eB }, [eB]);
  assert.deepEqual((await data.portalVisits(me)).done.map((v) => v.id), [mine.id]);
  const v = await data.portalReportVisit(me, mine.id);
  assert.equal(v.full, true); assert.equal(v.signatureId, mine.signature); assert.deepEqual(v.items[0].photos, mine.photos); assert.equal(v.notes, "ملاحظة عامة");
  assert.ok((await data.portalAttachment(me, mine.photos[0])).data.equals(png));
  assert.ok((await data.portalAttachment(me, mine.signature)).data.length);
  for (const id of [theirs.photos[0], theirs.signature, randomUUID(), "x"]) await assert.rejects(data.portalAttachment(me, id), status(404));
  await assert.rejects(data.portalVisit(me, theirs.id), status(404));
  await assert.rejects(data.portalReportVisit(me, theirs.id), status(404));
  assert.ok(!JSON.stringify([await data.portalVisits(me), v]).match(/داخلي/), "no internal names or schedule notes");
});

test("PM: a contract visit across buildings shows only the granted building's items, without signature or report", async () => {
  const { me } = await member(), c = await doc({ elevators: [eA, eB] }), v = await visit({ contract: c.id }, [eA, eB]);
  const d = await data.portalVisit(me, v.id);
  assert.equal(d.full, false); assert.deepEqual(d.items.map((i) => i.note), ["ملاحظة 0"]); assert.equal(d.failed, 1);
  assert.deepEqual([d.notes, d.signoffName, d.signatureId], ["", "", null]);
  assert.notEqual(d.siteName, "موقع كل المباني");
  assert.ok(await data.portalAttachment(me, v.photos[0]));
  await assert.rejects(data.portalAttachment(me, v.photos[1]), status(404));
  await assert.rejects(data.portalAttachment(me, v.signature), status(404));
  await assert.rejects(data.portalReportVisit(me, v.id), status(404));
});

test("PM: an item whose building is unknown never unlocks the report; unfinished visits reveal no results", async () => {
  const { me } = await member(), c = await doc({ elevators: [eA] });
  const v = await visit({ contract: c.id }, [eA, null]);
  assert.equal((await data.portalVisit(me, v.id)).full, false);
  const w = await visit({ building: A }, [eA], "in_progress"), d = await data.portalVisit(me, w.id);
  assert.deepEqual(d.items, []); assert.equal(d.failed, 0);
  await assert.rejects(data.portalAttachment(me, w.photos[0]), status(404));
  await assert.rejects(data.portalReportVisit(me, w.id), status(404));
  const s = await visit({ building: A }, [], "scheduled");
  assert.ok((await data.portalVisits(me)).upcoming.some((x) => x.id === s.id));
  assert.equal((await data.portalBuildings(me))[0].nextVisit, today);
  await q(`update pm_visits set scheduled_date = $2 where id = $1`, [s.id, shift(-9)]);
  assert.equal((await data.portalBuildings(me))[0].nextVisit, shift(-9), "an overdue visit is not hidden as \"nothing scheduled\"");
});

/* ---------- balances ---------- */
test("balances need can_view_finance, read live from the database", async () => {
  const { me } = await member(); await doc({ elevators: [eA] });
  await assert.rejects(data.portalStatement(me), status(403));
  await assert.rejects(data.portalStatement({ ...me, canViewFinance: true }), status(403), "a stale session object is not enough");
  await admin.updatePortalUser(me.id, { name: "س", buildingIds: [A], canViewFinance: true }, boss);
  assert.equal((await data.portalStatement(me)).total, 1150);
  await admin.revokePortalUser(me.id);
  await assert.rejects(data.portalStatement(me), status(403));
});

test("a document is visible only when every one of its buildings is granted", async () => {
  const { me } = await member({ canViewFinance: true });
  const mine = await doc({ elevators: [eA] }), meta = await doc({ meta: { buildingId: A } });
  await doc({ elevators: [eB] }); await doc({ elevators: [eA, eB] }); await doc({ elevators: [eA], meta: { buildingId: B } }); await doc();   // hidden: other, shared, mixed, unknown
  const c2 = (await one(`insert into clients (name) values ('آخر') returning id`)).id; await doc({ client: c2, elevators: [eA] });
  const st = await data.portalStatement(me);
  assert.deepEqual([...new Set(st.lines.map((l) => l.serial))].sort(), [mine.serial, meta.serial].sort());
  assert.deepEqual(st.docs.map((d) => d.serial).sort(), [mine.serial, meta.serial].sort());
  assert.equal(st.total, 2300); assert.equal(st.overdue, 2300);
  await admin.updatePortalUser(me.id, { name: "س", buildingIds: [A, B], canViewFinance: true }, boss);
  assert.equal((await data.portalStatement(me)).total, 1150 * 5, "all but the one with no known building");
  assert.equal((await aging.clientStatement(client)).total, 1150 * 6, "the staff statement is unchanged");
  await grantless(me.id);
  await assert.rejects(aging.clientStatement(client, me.id), status(409), "what the PDF page renders");
});

test("the statement carries no follow-up, renewal or internal text", async () => {
  const { me } = await member({ canViewFinance: true }), c = await doc({ elevators: [eA] });
  await aging.addFollowup(c.id, { note: "متابعة سرية", nextOn: null }, boss.id);
  await q(`insert into contract_renewal_events (contract_root_id, kind, end_date, note) values ($1, 'note', $2, 'تجديد سري')`, [c.id, shift(300)]);
  assert.ok(!/سري/.test(JSON.stringify(await data.portalStatement(me))));
});

/* ---------- breakdowns ---------- */
test("a breakdown reaches the staff board linked to the elevator and its contract, and notifies whoever follows tickets", async () => {
  const { me } = await member(), c = await doc({ elevators: [eA] });
  const r = await data.createBreakdown(me, { elevatorId: eA, priority: "high", description: "الباب لا يغلق" });
  const t = await one(`select * from tickets where id = $1`, [r.id]);
  assert.deepEqual([t.client_id, t.elevator_id, t.contract_root_id, t.portal_user_id, t.priority, t.status, t.reporter_phone, t.receiver, t.created_by], [client, eA, c.id, me.id, "high", "open", PHONE, "بوابة العملاء", null]);
  const told = (await q(`select user_id, href from user_notifications where ref_id = $1`, [r.id])).rows;
  assert.deepEqual(told.map((x) => x.user_id).sort(), [boss.id, watcher].sort()); assert.equal(told[0].href, `/tickets?ticket=${r.id}`);
  const { listTickets } = await import("../lib/tickets-db");
  assert.ok((await listTickets()).some((x) => x.id === r.id));
  assert.deepEqual((await data.portalTickets(me)).map((x) => [x.number, x.status, x.description]), [[r.number, "open", "الباب لا يغلق"]]);
});

test("breakdowns: other elevators are refused, staff text stays private, double taps and floods are contained", async () => {
  const { me } = await member();
  await assert.rejects(data.createBreakdown(me, { elevatorId: eB, priority: "normal", description: "س" }), status(404));
  await q(`insert into tickets (client_id, client, location, description, receiver, elevator_id) values ($1, 'ع', 'م', 'كلام الموظف', 'س', $2), ($1, 'ع', 'م', 'مبنى آخر', 'س', $3)`, [client, eA, eB]);
  assert.deepEqual((await data.portalTickets(me)).map((t) => t.description), [null]);
  const same = await Promise.all([1, 2, 3].map(() => data.createBreakdown(me, { elevatorId: eA, priority: "normal", description: "توقف" })));
  assert.equal(new Set(same.map((x) => x.id)).size, 1); assert.equal(same.filter((x) => !x.existing).length, 1);
  for (let i = 1; i < data.MAX_REPORTS_PER_HOUR; i++) await data.createBreakdown(me, { elevatorId: eA, priority: "normal", description: `عطل ${i}` });
  await assert.rejects(data.createBreakdown(me, { elevatorId: eA, priority: "normal", description: "زيادة" }), status(429));
});

/* ---------- lifecycle ---------- */
test("merging a client keeps its portal users with their buildings; deleting a user keeps their tickets", async () => {
  const { me, cookie: c } = await member(), into = (await one(`insert into clients (name) values ('الباقي') returning id`)).id;
  const r = await data.createBreakdown(me, { elevatorId: eA, priority: "normal", description: "س" });
  await clients.mergeClients(client, into);
  const now = (await auth.portalFromCookie(c))!;
  assert.equal(now.clientId, into); assert.deepEqual((await data.portalBuildings(now)).map((b) => b.id), [A]);
  assert.equal((await data.portalTickets(now)).length, 1);
  await setup.query(`delete from portal_users where id = $1`, [me.id]);
  assert.deepEqual(await one(`select portal_user_id, tenant_id from tickets where id = $1`, [r.id]), { portal_user_id: null, tenant_id: DEF });
});

test("migration 011 is re-runnable on a live schema", async () => {
  const { me } = await member();
  await setup.query(readFileSync("db/migrations/011_customer_portal.sql", "utf8"));
  assert.deepEqual((await data.portalBuildings(me)).map((b) => b.id), [A]);
});
