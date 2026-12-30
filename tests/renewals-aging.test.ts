import { after, before, beforeEach, test, runtimeUrl, useDefaultTenant, inDefaultTenant } from "./helpers/tenant";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import { Pool } from "pg";
import { followupSchema } from "../lib/aging-types";
import { renewalActionSchema, stageOf } from "../lib/renewal-types";
import { csvPhone, toCsv } from "../lib/csv";

// Contract renewals and receivables aging (migration 010): queue, reminders, rollover drafts, buckets, follow-ups, exports, tenancy.
// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.RENEWALS_TEST_DATABASE_URL;
if (!url || !/^elevator_renewals_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set RENEWALS_TEST_DATABASE_URL to a dedicated elevator_renewals_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production
delete process.env.NOTIFY_DRIVER;

let db: typeof import("../lib/db");
let rn: typeof import("../lib/renewals");
let ag: typeof import("../lib/aging");
let docs: typeof import("../lib/documents");
let pm: typeof import("../lib/pm");
let finance: typeof import("../lib/finance");
let notify: typeof import("../lib/notify");
const run = promisify(execFile);
const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
const q = (sql: string, p: unknown[] = []) => db.db.query(sql, p);
const n = async (sql: string, p: unknown[] = []) => (await q(`select count(*)::int as n from ${sql}`, p)).rows[0].n as number;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());
const shift = (days: number, from = today) => { const d = new Date(`${from}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const status = (s: number) => ({ status: s });
const TABLES = ["contract_renewal_events", "contract_reminder_logs", "receivable_followups"];
let DEF: string, OTHER: string, client: string, building: string, elevators: string[], sales: string, boss: string, viewer: string;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  DEF = await useDefaultTenant(setup);
  OTHER = (await setup.query(`select create_tenant('other', 'منشأة أخرى') as id`)).rows[0].id;
  db = await import("../lib/db"); rn = await import("../lib/renewals"); ag = await import("../lib/aging"); docs = await import("../lib/documents");
  pm = await import("../lib/pm"); finance = await import("../lib/finance"); notify = await import("../lib/notify");
  await inDefaultTenant(async () => {
    const user = async (name: string, phone: string, role: string) => (await q(`insert into users (username, display_name, password_hash, role_id, phone) values ($1, $1, 'x', $2, $3) returning id`, [name, role, phone])).rows[0].id as string;
    const role = async (name: string, perms: string) => (await q(`insert into roles (name, permissions) values ($1, $2::text[]) returning id`, [name, perms])).rows[0].id as string;
    boss = await user("المدير", "0500000001", (await q(`select id from roles where is_admin limit 1`)).rows[0].id);
    sales = await user("المبيعات", "0500000002", await role("مبيعات اختبار", "{contracts.view,contracts.create,contracts.edit}"));
    viewer = await user("مشاهد", "0500000003", await role("مشاهد اختبار", "{contracts.view}"));
  });
});
beforeEach(async () => {
  delete process.env.NOTIFY_DRIVER;
  await setup.query("truncate documents, clients, user_notifications cascade");   // cleanup is an admin action
  client = (await q(`insert into clients (name, phone) values ('عميل الاختبار', '0551112222') returning id`)).rows[0].id;
  building = (await q(`insert into buildings (client_id, name, label) values ($1, 'العزيزية', 'برج 1') returning id`, [client])).rows[0].id;
  elevators = [];
  for (const e of ["مصعد 1", "مصعد 2"]) elevators.push((await q(`insert into elevators (building_id, name_or_number) values ($1, $2) returning id`, [building, e])).rows[0].id);
});
after(async () => { await setup.end(); await db?.endPool(); });

let seq = 0;
async function contract(end: string, o: { start?: string; status?: string; state?: string; periodic?: boolean; net?: number; vat?: number; opening?: number; client?: string; renewalOf?: string } = {}) {
  const id = randomUUID(), start = o.start ?? shift(-364, end), net = o.net ?? 1000, vat = o.vat ?? 15, st = o.status ?? "confirmed";
  await q(`insert into documents (id, root_id, doc_type, status, serial_number, client_id, title, project_location, issue_date, vat_rate, subtotal, vat_amount, total, renewal_of_contract_id, meta)
           values ($1, $1, 'contract', $2, $3, $4, 'عقد صيانة', 'العزيزية', $5, $6, $7::numeric, round($7::numeric * $6 / 100, 2), $7::numeric + round($7::numeric * $6 / 100, 2), $8, $9::jsonb)`,
    [id, st, st === "draft" ? null : `T-${++seq}`, o.client ?? client, start, vat, net, o.renewalOf ?? null, JSON.stringify({ startDate: start, endDate: end, elevatorsCount: 2, pricePerElevator: net / 2, buildingId: building })]);
  await q(`insert into contract_tracking (root_id, state, requires_periodic_visits, opening_paid) values ($1, $2, $3, $4)`, [id, o.state ?? "active", o.periodic ?? true, o.opening ?? 0]);
  for (const e of elevators) await q(`insert into contract_elevators_link (contract_root_id, elevator_id) values ($1, $2)`, [id, e]);
  return id;
}
async function quote(state: string, net = 1000) {
  const id = randomUUID();
  await q(`insert into documents (id, root_id, doc_type, status, serial_number, client_id, title, project_location, issue_date, vat_rate, subtotal, vat_amount, total) values ($1, $1, 'quote', 'confirmed', $2, $3, 'عرض', 'م', $4, 15, $5::numeric, $5::numeric * 0.15, $5::numeric * 1.15)`, [id, `Q-${++seq}`, client, today, net]);
  await q(`insert into quote_tracking (root_id, status) values ($1, $2)`, [id, state]);
  return id;
}
/** a claim due `ago` days ago (negative: in the future) */
const claim = async (root: string, amount: number, ago: number | null, o: { quote?: boolean; issued?: string } = {}) =>
  (await q(`insert into invoices (client_id, ${o.quote ? "quote_root_id" : "contract_root_id"}, amount, vat_rate, due_date, issued_at) select client_id, id, $2, vat_rate, $3, coalesce($4::timestamptz, now()) from documents where id = $1 returning id`,
    [root, amount, ago === null ? null : shift(-ago), o.issued ?? null])).rows[0].id as string;
const pay = (invoice: string, amount: number) => q(`insert into payments (invoice_id, client_id, amount) select id, client_id, $2 from invoices where id = $1`, [invoice, amount]);
const schedule = async (col: "contract_root_id" | "building_id", target: string, frequency: string, o: { title?: string; end?: string; active?: boolean } = {}) =>
  (await q(`insert into pm_schedules (title, ${col}, frequency, start_date, end_date, generate_from, assigned_to, checklist, notes, active) values ($1, $2, $3, $4, $5, $4, $6, '["الأبواب"]', 'ملاحظة', $7) returning id`,
    [o.title ?? frequency, target, frequency, shift(-300), o.end ?? null, sales, o.active ?? true])).rows[0].id as string;
const queue = async (day = today) => (await rn.renewalQueue(day)).map((r) => [r.rootId, r.stage, r.daysLeft]);
const logs = async () => (await q(`select contract_root_id as root, stage, sms_status as sms, sms_attempts as tries from contract_reminder_logs order by notified_at, stage`)).rows;
const inbox = async (user: string) => (await q(`select title, href from user_notifications where user_id = $1 order by created_at`, [user])).rows;
/** devOutbox is process-wide: messages sent while fn runs */
async function smsDuring(fn: () => Promise<unknown>) { const at = notify.devOutbox().length; await fn(); return notify.devOutbox().slice(at); }

/* ---------- schema & isolation ---------- */
test("new tables: tenant_id default, forced RLS, isolation policy, composite foreign keys; the view runs as its caller", async () => {
  for (const t of TABLES) {
    assert.deepEqual((await setup.query(`select relrowsecurity, relforcerowsecurity from pg_class where oid = $1::regclass`, [t])).rows[0], { relrowsecurity: true, relforcerowsecurity: true }, t);
    assert.equal((await setup.query(`select 1 from pg_policies where tablename = $1 and policyname = 'tenant_isolation'`, [t])).rowCount, 1, t);
    assert.match((await setup.query(`select column_default d from information_schema.columns where table_name = $1 and column_name = 'tenant_id'`, [t])).rows[0].d, /insert_tenant_id/);
    assert.deepEqual((await setup.query(`select conname from pg_constraint where conrelid = $1::regclass and contype = 'f' and array_length(conkey, 1) = 1 and confrelid <> 'tenants'::regclass`, [t])).rows, [], t);
  }
  assert.deepEqual((await setup.query(`select reloptions from pg_class where oid = 'receivable_aging'::regclass`)).rows[0].reloptions, ["security_invoker=true"]);
});

test("another company sees none of it and cannot act on it", async () => {
  const root = await contract(shift(10));
  await claim(root, 100, 5);
  await rn.queueRenewalReminders();
  await rn.recordRenewalAction(root, { action: "note", note: "اتصال" }, sales);
  await ag.addFollowup(root, { note: "وعد", nextOn: null }, boss);
  await db.withTenant(OTHER, async () => {
    for (const t of [...TABLES, "receivable_aging"]) assert.equal(await n(t), 0, t);
    assert.deepEqual([await rn.renewalQueue(), (await ag.agingReport()).rows, await ag.listFollowups(root)], [[], [], []]);
    await assert.rejects(rn.recordRenewalAction(root, { action: "decline", note: "x" }, boss), status(404));
    await assert.rejects(ag.addFollowup(root, { note: "x", nextOn: null }, boss), status(404));
    await assert.rejects(ag.clientStatement(client), status(404));
    await assert.rejects(rn.renewalOptions(root), status(404));
    await assert.rejects(q(`insert into contract_reminder_logs (contract_root_id, end_date, stage) values ($1, $2, '30')`, [root, today]), { code: "23503" });
    await assert.rejects(q(`insert into receivable_followups (tenant_id, root_id, note) values ($1, $2, 'x')`, [DEF, root]), { code: "42501" });
  });
});

/* ---------- queue ---------- */
test("stage boundaries, and a contract without a usable end date runs one year from its start", async () => {
  assert.deepEqual([-1, 0, 30, 31, 60, 61, 90, 91].map(stageOf), ["overdue", "30", "30", "60", "60", "90", "90", null]);
  const end = async (meta: object) => (await q(`select contract_end_on($1::jsonb, '2026-01-15') as d`, [JSON.stringify(meta)])).rows[0].d;
  assert.deepEqual([await end({ endDate: "2026-06-30" }), await end({}), await end({ startDate: "2026-03-01", endDate: "" }), await end({ startDate: "سيئ", endDate: "2026-13-45" })],
    ["2026-06-30", "2027-01-14", "2027-02-28", "2027-01-14"]);
});

test("queue: active confirmed contracts ending within 90 days or already ended, soonest first", async () => {
  const [d91, d90, d0, over] = [await contract(shift(91)), await contract(shift(90)), await contract(today), await contract(shift(-1))];
  await contract(shift(5), { status: "draft" }); await contract(shift(5), { state: "cancelled" }); await contract(shift(5), { state: "pending" });
  assert.deepEqual(await queue(), [[over, "overdue", -1], [d0, "30", 0], [d90, "90", 90]]);
  assert.ok(!(await queue()).some(([r]) => r === d91));
});

test("queue: a draft renewal keeps the contract listed with its draft; a confirmed one removes it; a cancelled one brings it back", async () => {
  const root = await contract(shift(20)), next = await contract(shift(385), { status: "draft", renewalOf: root });
  assert.equal((await rn.renewalQueue())[0].draftId, next);
  await q(`update documents set status = 'confirmed', serial_number = 'T-next' where id = $1`, [next]);
  assert.deepEqual(await queue(), []);
  await q(`update contract_tracking set state = 'cancelled' where root_id = $1`, [next]);
  assert.deepEqual((await rn.renewalQueue()).map((r) => [r.rootId, r.draftId]), [[root, null]]);
});

test("declining stops reminders for that term only; reopening or extending the contract returns it", async () => {
  const root = await contract(shift(20));
  await rn.recordRenewalAction(root, { action: "decline", note: "باع المبنى" }, sales);
  assert.deepEqual((await rn.renewalQueue()).map((r) => [r.declined, r.lastNote]), [[true, "باع المبنى"]]);
  assert.equal(await rn.queueRenewalReminders(), 0);
  await rn.recordRenewalAction(root, { action: "reopen" }, sales);
  assert.equal((await rn.renewalQueue())[0].declined, false);
  await rn.recordRenewalAction(root, { action: "decline", note: "مرة أخرى" }, sales);
  // a confirmed document is locked: extending the term is a new confirmed revision
  await q(`update documents set status = 'superseded' where id = $1`, [root]);
  await q(`insert into documents (id, root_id, parent_id, revision, doc_type, status, serial_number, client_id, title, issue_date, meta)
           select $2, root_id, id, 2, doc_type, 'confirmed', serial_number || '-R2', client_id, title, issue_date, meta || $3::jsonb from documents where id = $1`, [root, randomUUID(), JSON.stringify({ endDate: shift(50) })]);
  assert.equal((await rn.renewalQueue())[0].declined, false, "a new end date is a new decision");
  assert.equal(renewalActionSchema.safeParse({ action: "decline", note: "  " }).success, false);
});

/* ---------- reminders ---------- */
test("one reminder per stage however often the job runs, one digest per person, to people who can renew", async () => {
  const a = await contract(shift(45)), b = await contract(shift(-3));
  assert.deepEqual([await rn.queueRenewalReminders(), await rn.queueRenewalReminders()], [2, 0]);
  assert.deepEqual((await logs()).map((l) => [l.root, l.stage]).sort(), [[a, "60"], [b, "overdue"]].sort(), "only the current stage, no backfilled 90");
  for (const u of [boss, sales]) assert.deepEqual(await inbox(u), [{ title: "عقدان للتجديد: منتهية 1، من 31 إلى 60 يوماً 1", href: "/contracts?renewals=all" }]);
  assert.deepEqual(await inbox(viewer), []);
  assert.equal(await rn.queueRenewalReminders(shift(15)), 1, "30 days left: the next stage");
  assert.equal(await rn.queueRenewalReminders(shift(46)), 1, "ended");
  assert.deepEqual((await logs()).filter((l) => l.root === a).map((l) => l.stage), ["60", "30", "overdue"]);
  assert.match((await inbox(boss))[1].title, /^عقد للتجديد \(T-\d+ · عميل الاختبار\): حتى 30 يوماً$/);
});

test("simultaneous jobs log and notify once", async () => {
  await contract(shift(10)); await contract(shift(70));
  const r = await Promise.all([1, 2, 3, 4].map(() => rn.queueRenewalReminders()));
  assert.equal(r.reduce((x, y) => x + y), 2);
  assert.deepEqual([await n("contract_reminder_logs"), (await inbox(boss)).length <= 2], [2, true]);
});

test("SMS: none without a driver and never sent retroactively; with one, a single digest to staff and never to customers", async () => {
  const first = await contract(shift(10));
  assert.deepEqual(await smsDuring(() => rn.runRenewalJob()), []);
  assert.deepEqual((await logs()).map((l) => l.sms), ["none"]);
  process.env.NOTIFY_DRIVER = "log";
  assert.deepEqual(await smsDuring(() => rn.runRenewalJob()), [], "enabling SMS does not blast old reminders");
  await contract(shift(40)); await contract(shift(80));
  const sent = await smsDuring(() => Promise.all([rn.runRenewalJob(), rn.runRenewalJob()]));
  assert.deepEqual([...new Set(sent.map((m) => m.to))].sort(), ["0500000001", "0500000002"], "never the viewer or the customer");
  assert.equal(sent.length, 2, "one message each for both contracts");
  assert.deepEqual((await logs()).filter((l) => l.root !== first).map((l) => [l.sms, l.tries]), [["sent", 1], ["sent", 1]]);
  assert.deepEqual(await smsDuring(() => rn.runRenewalJob()), []);
});

test("SMS: a failed send is retried up to the limit; an interrupted one is not repeated", async () => {
  process.env.NOTIFY_DRIVER = "log";
  await contract(shift(10));
  await rn.queueRenewalReminders();
  const outbox = notify.devOutbox() as unknown as { push: unknown };
  outbox.push = () => { throw new Error("gateway down"); };
  try { for (let i = 0; i < rn.MAX_SMS_ATTEMPTS + 2; i++) assert.equal(await rn.deliverRenewalSms(), 0); } finally { delete outbox.push; }
  assert.deepEqual((await logs()).map((l) => [l.sms, l.tries]), [["failed", rn.MAX_SMS_ATTEMPTS]]);
  await q(`update contract_reminder_logs set sms_status = 'sending'`);
  assert.deepEqual(await smsDuring(() => rn.runRenewalJob()), []);
});

test("the job runner reminds active companies only and still generates visits", async () => {
  const ours = await contract(shift(10));
  const theirs = await db.withTenant(OTHER, async () => {
    const c = (await q(`insert into clients (name) values ('ع') returning id`)).rows[0].id, id = randomUUID();
    await q(`insert into documents (id, root_id, doc_type, status, serial_number, client_id, title, issue_date, meta) values ($1, $1, 'contract', 'confirmed', 'O-1', $2, 'عقد', $3, $4::jsonb)`, [id, c, today, JSON.stringify({ startDate: shift(-300), endDate: shift(10) })]);
    return id;
  });
  const job = async () => (await run("node", ["scripts/generate-visits.mjs"], { env: { ...process.env } })).stdout;
  const count = async (root: string) => (await setup.query(`select count(*)::int n from contract_reminder_logs where contract_root_id = $1`, [root])).rows[0].n;
  await setup.query(`update tenants set status = 'suspended' where id = $1`, [OTHER]);
  try {
    assert.deepEqual((await rn.runRenewalJob()).map((r) => r.tenantId), [DEF]);
    const out = await job();
    assert.match(out, /Monthly visits generated/); assert.match(out, /renewal-reminders:/);
    assert.equal(await db.withTenant(OTHER, () => rn.queueRenewalReminders()), 0, "even with the suspended company bound");
    assert.deepEqual([await count(ours), await count(theirs)], [1, 0]);
  } finally { await setup.query(`update tenants set status = 'active' where id = $1`, [OTHER]); }
  await job();
  assert.equal(await count(theirs), 1, "reactivated: the next run catches up");
});

/* ---------- rollover ---------- */
test("renewal draft: next term, same client, building, elevators and map; logged; a second click opens the same draft", async () => {
  const end = shift(20), root = await contract(end);
  await q(`insert into contract_locations (contract_root_id, map_url) values ($1, 'https://maps.google.com/?q=1,1')`, [root]);
  const r = await docs.renewContract(root, sales);
  assert.equal(r.existing, false);
  const d = (await q(`select status, client_id, project_location, subtotal::float8 as net, meta, renewal_of_contract_id as prev from documents where id = $1`, [r.id])).rows[0];
  assert.deepEqual([d.status, d.client_id, d.project_location, d.net, d.prev, d.meta.startDate, d.meta.buildingId], ["draft", client, "العزيزية", 1000, root, shift(1, end), building]);
  assert.deepEqual((await q(`select elevator_id from contract_elevators_link where contract_root_id = $1`, [r.id])).rows.map((x) => x.elevator_id).sort(), [...elevators].sort());
  assert.equal(await n(`contract_locations where contract_root_id = $1`, [r.id]), 1);
  assert.deepEqual((await q(`select kind, end_date, renewal_root_id as r, created_by from contract_renewal_events where contract_root_id = $1`, [root])).rows, [{ kind: "draft_created", end_date: end, r: r.id, created_by: sales }]);
  assert.deepEqual(await docs.renewContract(root, sales), { id: r.id, existing: true });
  assert.equal((await rn.renewalOptions(root)).existingId, r.id);
});

test("simultaneous renewals create one draft; deleting it or cancelling the renewal allows another", async () => {
  const root = await contract(shift(20));
  const rs = await Promise.all([1, 2, 3, 4].map(() => docs.renewContract(root, sales)));
  assert.deepEqual([new Set(rs.map((r) => r.id)).size, rs.filter((r) => !r.existing).length, await n(`documents where renewal_of_contract_id = $1`, [root])], [1, 1, 1]);
  await docs.deleteDraft(rs[0].id);
  assert.equal(await n(`contract_renewal_events where contract_root_id = $1 and renewal_root_id is null`, [root]), 1, "history survives the draft");
  const second = await docs.renewContract(root, sales);
  assert.equal(second.existing, false);
  await q(`update documents set status = 'confirmed', serial_number = 'T-second' where id = $1`, [second.id]);
  assert.equal((await docs.renewContract(root, sales)).id, second.id);
  await q(`update contract_tracking set state = 'cancelled' where root_id = $1`, [second.id]);
  assert.equal((await docs.renewContract(root, sales)).existing, false);
});

test("PM re-binding: chosen schedules are copied, silent until the renewal is confirmed, and the old ones keep their contract", async () => {
  const end = shift(20), root = await contract(end), quarterly = await schedule("contract_root_id", root, "quarterly"), left = await schedule("contract_root_id", root, "annual", { end });
  const r = await docs.renewContract(root, sales, { pmScheduleIds: [quarterly, quarterly] });
  const copy = (await q(`select id, frequency, start_date, end_date, assigned_to, checklist, notes, active from pm_schedules where contract_root_id = $1`, [r.id])).rows;
  assert.deepEqual(copy, [{ id: copy[0]?.id, frequency: "quarterly", start_date: shift(-300), end_date: null, assigned_to: sales, checklist: ["الأبواب"], notes: "ملاحظة", active: true }]);
  assert.equal(await n(`pm_schedules where contract_root_id = $1 and id = any($2::uuid[])`, [root, [quarterly, left]]), 2);
  assert.equal(await n(`contract_renewal_events where kind = 'pm_rebound' and renewal_root_id = $1`, [r.id]), 1);
  await pm.generatePmVisits();
  assert.equal(await n(`pm_visits where schedule_id = $1`, [copy[0].id]), 0, "draft: no visits");
  await q(`update documents set status = 'confirmed', serial_number = 'T-pm' where id = $1`, [r.id]);
  await pm.generatePmVisits();
  const due = (await q(`select due_date from pm_visits where schedule_id = $1`, [copy[0].id])).rows.map((x) => x.due_date);
  assert.ok(due.length === 1 && due[0] > end, `first visit falls inside the new term: ${due}`);
});

test("PM re-binding: a schedule of another contract is refused and leaves no draft behind", async () => {
  const root = await contract(shift(20)), foreign = await schedule("contract_root_id", await contract(shift(200)), "quarterly"), paused = await schedule("contract_root_id", root, "annual", { active: false });
  for (const id of [foreign, paused, randomUUID()]) await assert.rejects(docs.renewContract(root, sales, { pmScheduleIds: [id] }), status(409));
  assert.equal(await n(`documents where renewal_of_contract_id = $1`, [root]), 0);
});

test("overlap with /visits: monthly schedules are flagged only while the contract has periodic visits", async () => {
  const root = await contract(shift(20)), off = await contract(shift(20), { periodic: false });
  for (const c of [root, off]) { await schedule("contract_root_id", c, "monthly"); await schedule("contract_root_id", c, "annual"); }
  const site = await schedule("building_id", building, "monthly", { title: "المبنى" });
  await schedule("building_id", building, "quarterly");
  const a = await rn.renewalOptions(root), b = await rn.renewalOptions(off);
  assert.deepEqual(a.schedules.map((s) => [s.frequency, s.overlaps]), [["annual", false], ["monthly", true]]);
  assert.deepEqual(a.siteOverlaps, [{ id: site, title: "المبنى" }]);
  assert.deepEqual([b.schedules.some((s) => s.overlaps), b.siteOverlaps], [false, []]);
});

/* ---------- aging ---------- */
const lines = async (root: string) => (await q(`select bucket, days_overdue as d, amount::float8 as a from receivable_aging where root_id = $1 order by due_on nulls last`, [root])).rows.map((r) => [r.bucket, r.d, r.a]);

test("bucket boundaries by due date; a claim without one ages from its issue date; the unclaimed rest is current", async () => {
  const root = await contract(shift(200), { net: 2000 });            // 2300 with VAT
  for (const ago of [-5, 0, 1, 30, 31, 60, 61, 90, 91]) await claim(root, 100, ago);
  await claim(root, 100, null, { issued: `${shift(-40)}T10:00:00Z` });
  assert.deepEqual(await lines(root), [["90+", 91, 100], ["61-90", 90, 100], ["61-90", 61, 100], ["31-60", 60, 100], ["31-60", 40, 100], ["31-60", 31, 100], ["1-30", 30, 100], ["1-30", 1, 100], ["current", 0, 100], ["current", 0, 100], ["current", 0, 1300]]);
  const { rows: [r], totals } = await ag.agingReport();
  assert.deepEqual([r.buckets, r.unclaimed, r.total, r.net, r.vat, r.daysOverdue, r.oldestDue], [{ current: 1500, "1-30": 200, "31-60": 300, "61-90": 200, "90+": 100 }, 1300, 2300, 2000, 300, 91, shift(-91)]);
  assert.equal(totals.total, 2300);
});

test("payments and the opening balance reduce the oldest claims first; lines always add up to the outstanding balance", async () => {
  const paid = await contract(shift(200), { net: 1000 });            // 1150
  const c1 = await claim(paid, 500, 100); await claim(paid, 650, 10); await pay(c1, 200);
  assert.deepEqual(await lines(paid), [["90+", 100, 300], ["1-30", 10, 650]]);
  const opened = await contract(shift(200), { net: 1000, opening: 600 });   // paid outside the ledger
  await claim(opened, 500, 100); await claim(opened, 650, 10);
  assert.deepEqual(await lines(opened), [["1-30", 10, 550]]);
  const settled = await contract(shift(200), { net: 1000, opening: 1150 }); await claim(settled, 100, 50);
  assert.deepEqual(await lines(settled), []);
  for (const v of ["contract_balances", "quote_balances"])
    assert.equal(await n(`${v} b where b.outstanding <> coalesce((select sum(amount) from receivable_aging a where a.root_id = b.root_id), 0)`), 0, v);
});

test("same documents and total as the finance page: no cancelled contracts, drafts, or quotes not yet approved", async () => {
  const live = await contract(shift(200)), dead = await contract(shift(200), { state: "cancelled" }); await contract(shift(200), { status: "draft" });
  const yes = await quote("approved"), no = await quote("sent");
  await claim(dead, 100, 50); await claim(yes, 400, 95, { quote: true });
  const { rows, totals } = await ag.agingReport();
  assert.deepEqual(rows.map((r) => [r.rootId, r.kind]), [[yes, "quote"], [live, "contract"]]);
  assert.ok(!rows.some((r) => r.rootId === no));
  assert.equal(totals.total, (await finance.financeKpis()).outstanding);
});

test("filters: a bucket keeps documents holding money in it, the tiles keep the whole picture, search forgives spelling", async () => {
  const late = await contract(shift(200)), fresh = await contract(shift(200), { client: (await q(`insert into clients (name, phone) values ('مؤسسة الإتقان', '0559998888') returning id`)).rows[0].id });
  await claim(late, 100, 95);
  const r = await ag.agingReport({ bucket: "90+" });
  assert.deepEqual([r.rows.map((x) => x.rootId), r.totals.count, r.totals.counts["90+"]], [[late], 2, 1]);
  for (const text of ["الاتقان", "0559998888", "موسسه"]) assert.deepEqual((await ag.agingReport({ q: text })).rows.map((x) => x.rootId), [fresh], text);
});

test("follow-ups: newest first, latest on the row, validated", async () => {
  const root = await contract(shift(200));
  await ag.addFollowup(root, { note: "الأولى", nextOn: null }, sales); await ag.addFollowup(root, { note: "الثانية", nextOn: shift(3) }, boss);
  assert.deepEqual((await ag.listFollowups(root)).map((f) => [f.note, f.nextOn, f.by]), [["الثانية", shift(3), "المدير"], ["الأولى", null, "المبيعات"]]);
  assert.equal((await ag.agingReport()).rows[0].lastFollowup?.note, "الثانية");
  await assert.rejects(ag.addFollowup(randomUUID(), { note: "x", nextOn: null }, boss), status(404));
  assert.deepEqual([{ note: " " }, { note: "x", nextOn: "2026-02-30" }, { note: "x", nextOn: "غداً" }, { note: "x" }].map((x) => followupSchema.safeParse(x).success), [false, false, false, true]);
});

/* ---------- exports ---------- */
test("CSV: BOM, CRLF, quoting, no formula execution, leading zero kept", () => {
  assert.equal(toCsv([["أ", 1.5, 2, null], ['ق"ف,\n', "=1+1", "\u200f@x", "-5"]]), '\ufeff"أ",1.50,2,\r\n"ق""ف,\n","\'=1+1","\'\u200f@x","\'-5"\r\n');
  assert.deepEqual([csvPhone("0551112222"), csvPhone("+966 55")], ["055-111-2222", "+966 55"]);
});

test("aging CSV and customer statement carry VAT, CR and IBAN, and split 15% VAT exactly", async () => {
  await q(`update company_settings set company_name = 'شركة الاختبار', vat_number = '399999999900003', cr_number = '1010101010', bank_iban = $1`, [`SA${"0".repeat(22)}`]);
  await q(`update clients set name = '=HYPERLINK("x")' where id = $1`, [client]);
  const root = await contract(shift(200), { net: 1000 }), odd = await contract(shift(200), { net: 333.33 }); await claim(root, 100.01, 45); await claim(odd, 50, -3);
  const csv = await ag.agingCsv({ bucket: "31-60" });
  for (const s of ["شركة الاختبار", "الرقم الضريبي: 399999999900003", "السجل التجاري: 1010101010", `الآيبان: SA${"0".repeat(22)}`, "(النسبة الأساسية 15%)", '"\'=HYPERLINK(""x"")"', '"055-111-2222"', "1150,1000,150,15"]) assert.ok(csv.includes(s), s);
  assert.equal(csv.trim().split("\r\n").length, 11, "7 metadata lines, blank, header, one row, total");
  const st = await ag.clientStatement(client);
  assert.deepEqual(st.lines.map((l) => [l.amount, l.daysOverdue, l.claim !== null]), [[100.01, 45, true], [50, 0, true], [1049.99, 0, false], [333.33, 0, false]]);
  assert.deepEqual([st.total, st.overdue, st.buckets["31-60"], st.docs.length], [1533.33, 100.01, 100.01, 2]);
  assert.deepEqual(st.vat.map((v) => [v.rate, v.gross, Math.round((v.net + v.vat) * 100) / 100]), [[15, 1533.33, 1533.33]]);
  assert.ok(st.lines.every((l) => Math.abs(l.net + l.vat - l.amount) < 0.001));
  const idle = (await q(`insert into clients (name) values ('بلا رصيد') returning id`)).rows[0].id;
  await assert.rejects(ag.clientStatement(idle), status(409));
});

test("deleting a contract for good archives its renewal history and follow-ups", async () => {
  const root = await contract(shift(20));
  await rn.queueRenewalReminders(); await rn.recordRenewalAction(root, { action: "note", note: "اتصال" }, sales); await ag.addFollowup(root, { note: "وعد", nextOn: null }, boss);
  const { purgeContract } = await import("../lib/contract-admin");
  await purgeContract(root, "اختبار", "مدير");
  for (const t of TABLES) assert.equal(await n(t), 0, t);
  const snap = (await q(`select snapshot from deleted_archive where root_id = $1`, [root])).rows[0].snapshot;
  assert.deepEqual([snap.renewalEvents.length, snap.followups[0].note], [1, "وعد"]);
});
