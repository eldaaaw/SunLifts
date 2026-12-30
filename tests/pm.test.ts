import { after, before, beforeEach, test, inDefaultTenant, runtimeUrl, useDefaultTenant } from "./helpers/tenant";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import { Pool } from "pg";
import { completionProblem, DEFAULT_PM_CHECKS, type PmFrequency, type PmScheduleInput, type PmVisitDetail } from "../lib/pm-types";

// Preventive maintenance (migration 009): schedules, generation job, technician execution, sign-off, files, quote, tenancy.
// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.PM_TEST_DATABASE_URL;
if (!url || !/^elevator_pm_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set PM_TEST_DATABASE_URL to a dedicated elevator_pm_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production

let db: typeof import("../lib/db");
let pm: typeof import("../lib/pm");
let pmQuote: typeof import("../lib/pm-quote");
let gc: typeof import("../lib/storage-gc");
let st: typeof import("../lib/storage");
const run = promisify(execFile);
const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
const q = (sql: string, p: unknown[] = []) => db.db.query(sql, p);
const png = readFileSync("tests/fixtures/sample-logo.png");
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());
const TABLES = ["pm_schedules", "pm_visits", "pm_visit_items", "pm_visit_attachments"];
let DEF: string, OTHER: string, client: string, building: string, elevators: string[], tech: { id: string; displayName: string }, viewer: string;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  DEF = await useDefaultTenant(setup);
  OTHER = (await setup.query(`select create_tenant('other', 'منشأة أخرى') as id`)).rows[0].id;
  db = await import("../lib/db"); pm = await import("../lib/pm"); pmQuote = await import("../lib/pm-quote");
  gc = await import("../lib/storage-gc"); st = await import("../lib/storage");
  await inDefaultTenant(async () => {
    const role = async (name: string, perms: string) => (await q(`insert into roles (name, permissions) values ($1, $2::text[]) returning id`, [name, perms])).rows[0].id;
    const user = async (name: string, roleId: string) => (await q(`insert into users (username, display_name, password_hash, role_id) values ($1, $1, 'x', $2) returning id`, [name, roleId])).rows[0].id;
    tech = { id: await user("فني", await role("فني اختبار", "{visits.view,visits.manage}")), displayName: "فني" };
    viewer = await user("مشاهد", await role("مشاهد اختبار", "{visits.view}"));
  });
});
beforeEach(async () => {
  await setup.query("truncate documents, clients cascade; truncate stored_files, storage_gc");   // cleanup is an admin action
  client = (await q(`insert into clients (name, phone) values ('عميل الاختبار', '0500000001') returning id`)).rows[0].id;
  building = (await q(`insert into buildings (client_id, name, label, address) values ($1, 'العزيزية', 'برج 1', 'شارع 5') returning id`, [client])).rows[0].id;
  elevators = [];
  for (const n of ["مصعد 1", "مصعد 2"]) elevators.push((await q(`insert into elevators (building_id, name_or_number) values ($1, $2) returning id`, [building, n])).rows[0].id);
});
after(async () => { await setup.end(); await db?.endPool(); });

async function contract(start: string, end: string, o: { draft?: boolean; state?: string; periodic?: boolean; link?: string[] } = {}) {
  const id = randomUUID();
  await q(`insert into documents (id, root_id, doc_type, status, serial_number, client_id, title, project_location, issue_date, meta)
           values ($1, $1, 'contract', $2, $3, $4, 'عقد', 'العزيزية', $5, $6::jsonb)`,
    [id, o.draft ? "draft" : "confirmed", o.draft ? null : `T-${id.slice(0, 8)}`, client, start, JSON.stringify({ startDate: start, endDate: end, elevatorsCount: 2 })]);
  await q(`insert into contract_tracking (root_id, state, requires_periodic_visits) values ($1, $2, $3)`, [id, o.state ?? "active", o.periodic ?? true]);
  for (const e of o.link ?? elevators) await q(`insert into contract_elevators_link (contract_root_id, elevator_id) values ($1, $2)`, [id, e]);
  return id;
}
const input = (o: Partial<PmScheduleInput> = {}): PmScheduleInput => ({ target: "building", targetId: building, title: "صيانة وقائية", frequency: "monthly", startDate: today, checklist: ["الأبواب", "الفرامل"], ...o });
/** a schedule row with full control over its dates (createSchedule never back-fills the past) */
const raw = async (frequency: PmFrequency, start: string, o: { from?: string; end?: string; contract?: string } = {}) =>
  (await q(`insert into pm_schedules (title, ${o.contract ? "contract_root_id" : "building_id"}, frequency, start_date, end_date, generate_from, checklist) values ('جدول', $1, $2, $3, $4, $5, '["بند"]') returning id`,
    [o.contract ?? building, frequency, start, o.end ?? null, o.from ?? start])).rows[0].id as string;
const dates = async (id: string, col = "due_date") => (await q(`select ${col} as d from pm_visits where schedule_id = $1 order by due_date`, [id])).rows.map((r) => r.d as string);
const shift = (days: number) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const visitOf = async (id: string) => (await pm.getPmVisit((await q(`select id from pm_visits where schedule_id = $1 order by due_date limit 1`, [id])).rows[0].id))!;
/** a visit executable today, whatever weekday the suite runs on (Friday visits move to Saturday) */
async function started(o: Partial<PmScheduleInput> = {}): Promise<PmVisitDetail> {
  const v = await visitOf(await pm.createSchedule(input(o), null));
  await setup.query(`alter table pm_visits drop constraint if exists pm_visits_scheduled_date_check`);
  await q(`update pm_visits set scheduled_date = $2 where id = $1`, [v.id, today]);
  await pm.startVisit(v.id, v.version, tech.id);
  return (await pm.getPmVisit(v.id))!;
}
const results = (v: PmVisitDetail, fail: number[] = [], note = "تآكل") =>
  ({ version: v.version, notes: "", items: v.items.map((i, n) => ({ id: i.id, result: fail.includes(n) ? "fail" as const : "pass" as const, note: fail.includes(n) ? note : "" })) });
const signed = (v: PmVisitDetail, fail: number[] = [], note?: string) => ({ ...results(v, fail, note), signoffName: "أبو أحمد", absentReason: "" });
async function completed(fail: number[] = [], o: Partial<PmScheduleInput> = {}) {
  const v = await started(o);
  for (const n of fail) await pm.addItemPhoto(v.id, v.items[n].id, "image/png", png, tech.id);
  await pm.completeVisit(v.id, signed(v, fail), png, tech);
  return (await pm.getPmVisit(v.id))!;
}
const status = (s: number) => ({ status: s });

/* ---------- schema & isolation ---------- */
test("four PM tables: tenant_id, forced RLS, isolation policy, composite foreign keys only", async () => {
  for (const t of TABLES) {
    const r = (await setup.query(`select relrowsecurity, relforcerowsecurity from pg_class where oid = $1::regclass`, [t])).rows[0];
    assert.deepEqual(r, { relrowsecurity: true, relforcerowsecurity: true }, t);
    assert.equal((await setup.query(`select 1 from pg_policies where tablename = $1 and policyname = 'tenant_isolation'`, [t])).rowCount, 1, t);
    const single = await setup.query(`select conname from pg_constraint where conrelid = $1::regclass and contype = 'f' and array_length(conkey, 1) = 1 and confrelid <> 'tenants'::regclass`, [t]);
    assert.deepEqual(single.rows, [], t);
  }
});

test("another company sees no PM rows and cannot open, change or reference them", async () => {
  const v = await completed([0]);
  const photo = v.items[0].photos[0].id;
  await db.withTenant(OTHER, async () => {
    for (const t of TABLES) assert.equal((await q(`select count(*)::int as n from ${t}`)).rows[0].n, 0, t);
    assert.equal(await pm.getPmVisit(v.id), null);
    assert.equal(await pm.getAttachment(photo), null);
    assert.deepEqual([await pm.listSchedules(), await pm.listPmVisits("done")], [[], []]);
    await assert.rejects(pm.updateSchedule(v.scheduleId, { ...input(), active: false }), status(404));
    await assert.rejects(pm.deleteSchedule(v.scheduleId), status(404));
    await assert.rejects(pmQuote.createPmQuote(v.id, tech.id), status(404));
    await assert.rejects(pm.createSchedule(input(), null), status(400), "another company's building");
    await assert.rejects(q(`insert into pm_schedules (title, building_id, frequency, start_date, checklist) values ('x', $1, 'monthly', $2, '["a"]')`, [building, today]), /foreign key/);
    await assert.rejects(q(`insert into pm_visits (schedule_id, title, due_date, scheduled_date) values ($1, 'x', '2030-01-06', '2030-01-06')`, [v.scheduleId]), /foreign key/);
    await assert.rejects(q(`insert into pm_schedules (tenant_id, title, building_id, frequency, start_date, checklist) values ($1, 'x', $2, 'monthly', $3, '["a"]')`, [DEF, building, today]), /row-level security/);
  });
});

/* ---------- scheduling ---------- */
test("monthly, quarterly, semi-annual and annual: month-end clamp without drift, Friday to Saturday, one upcoming visit", async () => {
  const at = (id: string) => dates(id);
  const m = await raw("monthly", "2027-10-31"), qu = await raw("quarterly", "2027-11-30"), s = await raw("semi_annual", "2027-08-31"), a = await raw("annual", "2024-02-29");
  await pm.generatePmVisits("2028-03-15");
  assert.deepEqual(await at(m), ["2027-10-31", "2027-11-30", "2027-12-31", "2028-01-31", "2028-02-29", "2028-03-31"]);
  assert.deepEqual(await at(qu), ["2027-11-30", "2028-02-29", "2028-05-30"]);
  assert.deepEqual(await at(s), ["2027-08-31", "2028-02-29", "2028-08-31"]);
  assert.deepEqual(await at(a), ["2024-02-29", "2025-02-28", "2026-02-28", "2027-02-28", "2028-02-29", "2029-02-28"]);
  // 2027-12-31 and 2028-03-31 are Fridays: executed on Saturday, the original due date is kept
  assert.deepEqual((await dates(m, "scheduled_date")).filter((_, i) => i === 2 || i === 5), ["2028-01-01", "2028-04-01"]);
});

test("generation is idempotent, also when run concurrently, and catches up after downtime", async () => {
  const id = await raw("monthly", "2028-01-10");
  assert.equal(await pm.generatePmVisits("2028-01-01"), 1);
  assert.equal(await pm.generatePmVisits("2028-01-01"), 0);
  const n = await Promise.all([1, 2, 3, 4].map(() => pm.generatePmVisits("2028-04-20")));
  assert.equal(n.reduce((x, y) => x + y, 0), 4);
  assert.deepEqual(await dates(id), ["2028-01-10", "2028-02-10", "2028-03-10", "2028-04-10", "2028-05-10"]);
});

test("contract schedules stay inside the contract and stop when it is cancelled, drafted or without periodic visits; end_date is honoured", async () => {
  const root = await contract("2028-01-05", "2028-04-20");
  const s = await raw("monthly", "2027-12-15", { contract: root }), ended = await raw("monthly", "2028-01-10", { end: "2028-02-10" });
  await pm.generatePmVisits("2028-12-01");
  assert.deepEqual(await dates(s), ["2028-01-15", "2028-02-15", "2028-03-15", "2028-04-15"]);
  assert.deepEqual(await dates(ended), ["2028-01-10", "2028-02-10"]);
  for (const o of [{ draft: true }, { state: "cancelled" }, { periodic: false }]) {
    const c = await contract(today, shift(300), o);
    await assert.rejects(pm.createSchedule(input({ target: "contract", targetId: c }), null), status(409), JSON.stringify(o));
    assert.deepEqual(await dates(await raw("monthly", today, { contract: c })), []);
  }
  await q(`update contract_tracking set state = 'cancelled' where root_id = $1`, [root]);
  assert.equal((await pm.listSchedules()).find((x) => x.id === s)!.live, false);
  assert.equal((await pm.listPmVisits("open", { today: "2028-12-01" })).filter((v) => v.siteName.includes("عميل")).length, 0, "visits of a cancelled contract leave the lists");
});

test("a new schedule never invents overdue history: a start in the past yields only visits from today on", async () => {
  const id = await pm.createSchedule(input({ startDate: shift(-200), frequency: "quarterly" }), null);
  const d = await dates(id);
  assert.ok(d.length >= 1 && d.every((x) => x >= today), d.join());
  assert.equal((await pm.pmStats()).overdue, 0);
});

test("schedule input: exactly one existing target, an eligible technician, valid dates and checklist", async () => {
  const bad = (o: Partial<PmScheduleInput>) => pm.createSchedule(input(o), null);
  await assert.rejects(bad({ targetId: randomUUID() }), status(400));
  await assert.rejects(bad({ target: "elevator" }), status(400), "a building id is not an elevator");
  await assert.rejects(bad({ assignedTo: viewer }), status(400), "view-only users do not execute visits");
  await assert.rejects(bad({ endDate: shift(-1) }), { name: "ZodError" });
  await assert.rejects(bad({ checklist: [] }), { name: "ZodError" });
  await assert.rejects(bad({ checklist: ["أ", "أ"] }), { name: "ZodError" });
  await assert.rejects(bad({ frequency: "weekly" as PmFrequency }), { name: "ZodError" });
  await assert.rejects(q(`insert into pm_schedules (title, building_id, elevator_id, frequency, start_date, checklist) values ('x', $1, $2, 'monthly', $3, '["a"]')`, [building, elevators[0], today]), /pm_schedules_one_target/);
  const id = await bad({ target: "elevator", targetId: elevators[1], assignedTo: tech.id, checklist: DEFAULT_PM_CHECKS });
  const s = (await pm.listSchedules()).find((x) => x.id === id)!;
  assert.deepEqual([s.target, s.targetLabel, s.clientName, s.assignedName, s.live], ["elevator", "برج 1 - العزيزية — مصعد 2", "عميل الاختبار", "فني", true]);
});

test("due and overdue rollups: company-wide, per technician and per schedule", async () => {
  const D = "2028-05-10";   // Wednesday
  const id = await raw("monthly", "2028-03-08");
  await pm.generatePmVisits(D);                                                         // 03-08, 04-08, 05-08 overdue; 06-08 upcoming
  const other = await raw("annual", D); await raw("annual", "2028-05-14");
  await pm.generatePmVisits(D);
  await q(`update pm_visits set assigned_to = $2 where schedule_id = $1`, [other, tech.id]);
  assert.deepEqual({ ...(await pm.pmStats(D)) }, { overdue: 3, today: 1, week: 1, inProgress: 0, doneMonth: 0 });
  assert.deepEqual({ ...(await pm.pmStats(D, tech.id)) }, { overdue: 0, today: 1, week: 0, inProgress: 0, doneMonth: 0 });
  const s = (await pm.listSchedules(D)).find((x) => x.id === id)!;
  assert.deepEqual([s.overdue, s.nextDate], [3, "2028-03-08"]);
  assert.deepEqual([(await pm.listPmVisits("overdue", { today: D })).length, (await pm.listPmVisits("open", { today: D })).length], [3, 7], "3 missed + 1 upcoming, today + next year, next Sunday");
  assert.equal((await pm.listPmVisits("today", { today: D, userId: tech.id })).length, 1);
});

test("editing replans only upcoming visits; pausing hides open ones; history blocks deletion", async () => {
  const id = await raw("monthly", shift(-40), { from: shift(-40) });
  await pm.generatePmVisits();
  const past = (await dates(id)).filter((d) => d <= today);
  assert.ok(past.length >= 1);
  const edit = { title: "محدّث", frequency: "annual" as const, startDate: shift(20), checklist: ["بند"], assignedTo: tech.id, active: true };
  await pm.updateSchedule(id, edit);
  assert.deepEqual(await dates(id), [...past, shift(20)], "missed visits stay, the upcoming one follows the new plan");
  assert.ok((await q(`select bool_and(title = 'محدّث' and assigned_to = $2) ok from pm_visits where schedule_id = $1`, [id, tech.id])).rows[0].ok);
  await pm.updateSchedule(id, { ...edit, active: false });
  assert.equal((await pm.pmStats()).overdue, 0);
  assert.deepEqual(await dates(id), past);
  await pm.updateSchedule(id, edit);
  assert.ok((await pm.pmStats()).overdue >= 1, "resuming brings the missed ones back");
  await pm.deleteSchedule(id);
  assert.equal((await q(`select count(*)::int n from pm_visits`)).rows[0].n, 0);
  const v = await started();
  await assert.rejects(pm.deleteSchedule(v.scheduleId), status(409));
});

test("the job visits active companies only: runPmJob, generate-visits.mjs and the SQL function all skip a suspended one", async () => {
  const seed = () => db.withTenant(OTHER, async () => {
    const c = (await q(`insert into clients (name) values ('ع') returning id`)).rows[0].id;
    const b = (await q(`insert into buildings (client_id, name) values ($1, 'م') returning id`, [c])).rows[0].id;
    return (await q(`insert into pm_schedules (title, building_id, frequency, start_date, checklist) values ('ج', $1, 'monthly', $2, '["a"]') returning id`, [b, today])).rows[0].id as string;
  });
  const theirs = await seed(), ours = await raw("monthly", today);
  const count = async (id: string) => (await setup.query(`select count(*)::int n from pm_visits where schedule_id = $1`, [id])).rows[0].n;
  await setup.query(`update tenants set status = 'suspended' where id = $1`, [OTHER]);
  try {
    assert.deepEqual((await pm.runPmJob()).map((r) => r.tenantId), [DEF]);
    await run("node", ["scripts/generate-visits.mjs"], { env: { ...process.env } });
    await setup.query(`select generate_pm_visits()`);                                    // deploy/local/generate-visits.sh: admin role, no tenant bound
    assert.equal(await db.withTenant(OTHER, () => pm.generatePmVisits()), 0, "even with the suspended company bound");
    assert.deepEqual([await count(theirs), (await count(ours)) >= 1], [0, true]);
  } finally { await setup.query(`update tenants set status = 'active' where id = $1`, [OTHER]); }
  assert.match((await run("node", ["scripts/generate-visits.mjs"], { env: { ...process.env } })).stdout, /PM visits: [1-9]/);
  assert.ok((await count(theirs)) >= 1, "reactivated: the next run catches up");
  assert.equal((await setup.query(`select tenant_id from pm_visits where schedule_id = $1 limit 1`, [theirs])).rows[0].tenant_id, OTHER);
});

/* ---------- execution ---------- */
test("starting copies the checklist per elevator; later schedule or registry changes do not touch it", async () => {
  const root = await contract(today, shift(300), { link: [elevators[1]] });
  const c = await started({ target: "contract", targetId: root });
  assert.deepEqual(c.items.map((i) => i.label), ["الأبواب", "الفرامل"]);
  assert.match(c.items[0].elevatorLabel, /^مصعد 2 \(E-\d+\)$/);
  const v = await started();
  assert.deepEqual(v.items.map((i) => [i.elevatorLabel.slice(0, 6), i.label]), [["مصعد 1", "الأبواب"], ["مصعد 1", "الفرامل"], ["مصعد 2", "الأبواب"], ["مصعد 2", "الفرامل"]]);
  assert.deepEqual([v.status, v.assignedTo], ["in_progress", tech.id]);
  await pm.updateSchedule(v.scheduleId, { ...input({ checklist: ["بند جديد"] }), active: true });
  assert.equal((await pm.getPmVisit(v.id))!.items.length, 4);
  await assert.rejects(pm.startVisit(v.id, v.version, tech.id), status(409), "already started");
  const empty = (await q(`insert into buildings (client_id, name) values ($1, 'بلا مصاعد') returning id`, [client])).rows[0].id;
  assert.deepEqual((await started({ targetId: empty })).items.map((i) => i.elevatorLabel), ["الموقع", "الموقع"]);
});

test("a visit cannot start before its date or while its schedule is paused; rescheduling skips Friday and the past", async () => {
  const id = await pm.createSchedule(input({ startDate: shift(30) }), null);
  const v = await visitOf(id);
  await assert.rejects(pm.startVisit(v.id, v.version, tech.id), status(400));
  await assert.rejects(pm.rescheduleVisit(v.id, v.version, shift(-3)), status(400));
  await pm.rescheduleVisit(v.id, v.version, "2030-03-01");                               // a Friday
  const moved = (await pm.getPmVisit(v.id))!;
  assert.deepEqual([moved.date, moved.dueDate], ["2030-03-02", shift(30)]);
  await assert.rejects(pm.rescheduleVisit(v.id, v.version, shift(9)), status(409), "stale version");
  await pm.assignVisit(v.id, moved.version, tech.id);
  await assert.rejects(pm.assignVisit(v.id, moved.version + 1, viewer), status(400));
  await q(`update pm_visits set scheduled_date = '2025-01-01' where id = $1`, [v.id]);
  await q(`update pm_schedules set active = false where id = $1`, [id]);
  await assert.rejects(pm.startVisit(v.id, moved.version + 1, tech.id), status(409));
});

test("saving partial results: versioned, only this visit's items, a note survives only on a failure", async () => {
  const v = await started(), other = await started();
  const r = results(v, [1]);
  r.items[0] = { ...r.items[0], note: "لا تُحفظ" };
  assert.equal(await pm.saveResults(v.id, r), v.version + 1);
  const saved = (await pm.getPmVisit(v.id))!;
  assert.deepEqual(saved.items.map((i) => [i.result, i.note]), [["pass", ""], ["fail", "تآكل"], ["pass", ""], ["pass", ""]]);
  await assert.rejects(pm.saveResults(v.id, r), status(409), "stale version");
  await assert.rejects(pm.saveResults(v.id, { ...results(other), version: saved.version }), status(400), "another visit's items");
  await assert.rejects(pm.saveResults(v.id, { ...r, version: saved.version, items: [r.items[0], r.items[0]] }), status(400), "duplicates");
  assert.equal((await pm.getPmVisit(v.id))!.version, saved.version, "rejected saves change nothing");
});

test("completion rule (shared with the UI): every item checked, every failure with a note and a photo", () => {
  const item = (o: object) => ({ label: "الأبواب", result: "pass" as const, note: "", photos: [] as { id: string }[], ...o });
  assert.match(completionProblem([])!, /أكمل فحص/);
  assert.match(completionProblem([item({}), item({ result: "pending" })])!, /المتبقي 1/);
  assert.match(completionProblem([item({ result: "fail", photos: [{ id: "a" }], note: "  " })])!, /ملاحظة/);
  assert.match(completionProblem([item({ result: "fail", note: "خلل" })])!, /صورة/);
  assert.equal(completionProblem([item({}), item({ result: "fail", note: "خلل", photos: [{ id: "a" }] })]), null);
});

test("completing needs notes, photos and a sign-off; a refused completion leaves no change and no file", async () => {
  const v = await started();
  const fail = (body: object, sig: Buffer | null, re: RegExp) => assert.rejects(pm.completeVisit(v.id, body, sig, tech), (e: Error & { status?: number }) => e.status === 400 && re.test(e.message));
  await fail({ ...signed(v), items: signed(v).items.map((i, n) => (n ? i : { ...i, result: "pending" })) }, png, /أكمل فحص/);
  await fail(signed(v, [0], ""), png, /ملاحظة/);
  await fail(signed(v, [0]), png, /صورة/);
  await fail({ ...signed(v), signoffName: "" }, png, /اسم الموقّع/);
  await fail(signed(v), null, /توقيع العميل/);
  await fail(signed(v), Buffer.from("not a png"), /التوقيع غير صالحة/);
  const same = (await pm.getPmVisit(v.id))!;
  assert.deepEqual([same.status, same.version, same.items.every((i) => i.result === "pending")], ["in_progress", v.version, true]);
  assert.equal((await q(`select count(*)::int n from stored_files where key like 'pm-signatures/%'`)).rows[0].n, 0);

  await pm.addItemPhoto(v.id, v.items[0].id, "image/png", png, tech.id);
  assert.deepEqual(await pm.completeVisit(v.id, signed(v, [0]), png, tech), { failed: 1 });
  const done = (await pm.getPmVisit(v.id))!;
  assert.deepEqual([done.status, done.signoffName, done.technicianName, done.failed], ["completed", "أبو أحمد", "فني", 1]);
  assert.ok((await pm.getAttachment(done.signatureId!))!.data.equals(png));
  assert.equal((await pm.pmStats()).doneMonth, 1);
});

test("without the customer: a written reason replaces the signature; the database enforces a sign-off too", async () => {
  const v = await started();
  await assert.rejects(q(`update pm_visits set status = 'completed', completed_at = now() where id = $1`, [v.id]), /pm_visits_signoff/);
  await pm.completeVisit(v.id, { ...results(v), signoffName: "لا يُحفظ بلا توقيع", absentReason: "العميل غير موجود" }, null, tech);
  const d = (await pm.getPmVisit(v.id))!;
  assert.deepEqual([d.signoffName, d.absentReason, d.signatureId], ["", "العميل غير موجود", null]);
});

test("a completed visit is final: no saving, completing, photos or photo deletion", async () => {
  const v = await completed([0]);
  await assert.rejects(pm.saveResults(v.id, results(v)), status(409));
  await assert.rejects(pm.completeVisit(v.id, signed(v), png, tech), status(409));
  await assert.rejects(pm.addItemPhoto(v.id, v.items[0].id, "image/png", png, tech.id), status(409));
  await assert.rejects(pm.deleteItemPhoto(v.items[0].photos[0].id), status(409));
  await assert.rejects(pm.deleteItemPhoto(v.signatureId!), status(404), "signatures are not photos");
});

test("two devices completing at once: one wins, one signature is kept", async () => {
  const v = await started();
  const r = await Promise.allSettled([1, 2].map(() => pm.completeVisit(v.id, signed(v), png, tech)));
  assert.deepEqual(r.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  assert.equal((await q(`select count(*)::int n from stored_files where key like 'pm-signatures/%'`)).rows[0].n, 1);
});

/* ---------- storage ---------- */
test("photos: content must match the type, limited per item, bound to their visit", async () => {
  const v = await started(), other = await started();
  const add = (item: string, mime = "image/png", data = png) => pm.addItemPhoto(v.id, item, mime, data, tech.id);
  await assert.rejects(add(v.items[0].id, "image/jpeg"), status(400), "a PNG declared as JPEG");
  await assert.rejects(add(v.items[0].id, "image/svg+xml", Buffer.from("<svg/>")), status(400));
  await assert.rejects(add(v.items[0].id, "image/png", Buffer.alloc(3 * 1024 * 1024 + 1)), status(400));
  await assert.rejects(add(other.items[0].id), status(404), "another visit's item");
  for (let i = 0; i < 6; i++) await add(v.items[0].id);
  await assert.rejects(add(v.items[0].id), status(400));
  const row = (await q(`select storage_key from pm_visit_attachments limit 1`)).rows[0];
  assert.match(row.storage_key, /^pm-photos\/[0-9a-f-]{36}$/);
  await assert.rejects(q(`insert into pm_visit_attachments (visit_id, item_id, kind, mime, size, storage_key, sha256) values ($1, $2, 'photo', 'image/png', 1, 'pm-photos/x', repeat('0', 64))`, [other.id, v.items[0].id]), /foreign key/);
});

test("storage_gc: referenced PM files are never swept; deleted photos and purged contracts release theirs", async () => {
  const root = await contract(today, shift(300));
  const v = await started({ target: "contract", targetId: root });
  const kept = await pm.addItemPhoto(v.id, v.items[0].id, "image/png", png, tech.id), gone = await pm.addItemPhoto(v.id, v.items[0].id, "image/png", png, tech.id);
  const key = async (id: string) => (await q(`select storage_key from pm_visit_attachments where id = $1`, [id])).rows[0].storage_key as string;
  const [k1, k2] = [await key(kept), await key(gone)];
  assert.equal((await q(`select count(*)::int n from storage_gc`)).rows[0].n, 0, "uploads claimed their reservations");
  await pm.deleteItemPhoto(gone);
  assert.equal(await st.storage.head(k2), null);
  await q(`insert into storage_gc (key, delete_after, reason) values ($1, now() - interval '1 second', 'stale')`, [k1]);
  assert.equal((await gc.sweepDue()).kept, 1);
  assert.ok(await st.storage.head(k1), "still referenced");

  await pm.completeVisit(v.id, signed(v, [0]), png, tech);
  const sig = await key((await pm.getPmVisit(v.id))!.signatureId!);
  const { purgeContract } = await import("../lib/contract-admin");
  await purgeContract(root, "اختبار", "مدير");
  assert.equal((await q(`select count(*)::int n from pm_visits`)).rows[0].n, 0);
  for (const k of [k1, sig]) assert.equal(await st.storage.head(k), null, k);
  const snap = (await q(`select snapshot from deleted_archive where root_id = $1`, [root])).rows[0].snapshot;
  assert.deepEqual([snap.pmSchedules.length, snap.pmVisits.some((x: { id: string }) => x.id === v.id), snap.pmItems.length], [1, true, 4]);
});

test("scripts/storage-copy.ts carries PM files too", async () => {
  await completed([0]);
  const { copyAll } = await import("../scripts/storage-copy");
  process.env.S3_ENDPOINT = "http://127.0.0.1:9"; process.env.S3_BUCKET = "test-bucket"; process.env.S3_ACCESS_KEY_ID = "a"; process.env.S3_SECRET_ACCESS_KEY = "s"; process.env.S3_REGION = "auto";
  const r = await copyAll("postgres", "s3", true).catch((e: Error) => e);
  assert.ok(!(r instanceof Error), String(r));
  if (!(r instanceof Error)) assert.equal(r.total, 2, "the photo and the signature");
});

test("a building or elevator with a PM schedule is not deleted; an inspected elevator can go and its label stays", async () => {
  const assets = await import("../lib/assets");
  const id = await pm.createSchedule(input({ target: "elevator", targetId: elevators[0] }), null);
  await assert.rejects(assets.deleteElevator(elevators[0]), status(409));
  await pm.deleteSchedule(id);
  const v = await completed();
  await assets.deleteElevator(elevators[1]);
  assert.match((await pm.getPmVisit(v.id))!.items[3].elevatorLabel, /^مصعد 2/);
});

/* ---------- quote ---------- */
test("one-click quote: a draft with one unpriced line per failure, linked to the visit and contract, created once", async () => {
  const root = await contract(today, shift(300));
  const v = await completed([1, 2], { target: "contract", targetId: root });
  const all = await Promise.all([1, 2, 3].map(() => pmQuote.createPmQuote(v.id, tech.id)));
  assert.equal(new Set(all.map((x) => x.id)).size, 1, "repeated clicks open the same quote");
  assert.equal(all.filter((x) => !x.existing).length, 1);
  const { loadDocument, deleteDraft } = await import("../lib/documents");
  const d = (await loadDocument(all[0].id))!;
  assert.deepEqual([d.docType, d.status, d.client.id, d.client.phone, d.quoteTracking?.contractRootId], ["quote", "draft", client, "0500000001", root]);
  assert.deepEqual(d.items.map((i) => [i.quantity, i.unitPrice]), [[1, 0], [1, 0]]);
  assert.match(d.items[0].description, /مصعد 1 .*الفرامل — تآكل/);
  assert.equal((await pm.getPmVisit(v.id))!.quote?.docId, d.id);
  await deleteDraft(d.id!);
  assert.equal((await pm.getPmVisit(v.id))!.quote, null);
  assert.equal((await pmQuote.createPmQuote(v.id, tech.id)).existing, false, "deleting the draft allows a new one");
});

test("no quote from an unfinished or clean visit; a building visit quotes the building's client", async () => {
  const open = await started();
  await assert.rejects(pmQuote.createPmQuote(open.id, tech.id), status(409));
  await assert.rejects(pmQuote.createPmQuote((await completed()).id, tech.id), status(400));
  const { loadDocument } = await import("../lib/documents");
  const d = (await loadDocument((await pmQuote.createPmQuote((await completed([0])).id, tech.id)).id))!;
  assert.deepEqual([d.client.id, d.projectLocation, d.meta.buildingId, d.quoteTracking?.contractRootId], [client, "برج 1 - العزيزية", building, ""]);
});

/* ---------- report access ---------- */
test("report: the print token is bound to its visit and kind; a share link dies with a suspended company", async () => {
  Object.assign(process.env, { RENDER_SECRET: "r".repeat(40), LINK_SECRET: "l".repeat(40) });
  const { signPrintToken, verifyPrintToken } = await import("../lib/print-token");
  const { signShare } = await import("../lib/share");
  const { activeShareLink } = await import("../lib/tenants");
  const id = randomUUID(), t = signPrintToken(`pm:${id}`, "full", "pm");
  assert.ok(verifyPrintToken(`pm:${id}`, "full", t, "pm"));
  assert.ok(!verifyPrintToken(`pm:${randomUUID()}`, "full", t, "pm"));
  assert.ok(!verifyPrintToken(id, "full", t));
  const { token } = signShare(DEF, id);
  assert.deepEqual(await activeShareLink(token), { tenantId: DEF, docId: id });
  await setup.query(`update tenants set status = 'suspended' where id = $1`, [DEF]);
  try { assert.equal(await activeShareLink(token), null); }
  finally { await setup.query(`update tenants set status = 'active' where id = $1`, [DEF]); }
});
