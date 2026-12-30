import { after, before, beforeEach, test, runtimeUrl, useDefaultTenant, inDefaultTenant } from "./helpers/tenant";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import { Pool } from "pg";
import { dispatchActionSchema, durationLabel, movementSchema, partSchema, pendingMilestone, SLA_MINUTES, slaOf, usageSchema } from "../lib/dispatch-types";
import type { TicketPriority } from "../lib/tickets";

// Dispatch, spare parts and escalations (migration 012): timestamps, SLA job, notifications, stock concurrency, quote bridge, portal boundary, tenancy.
// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.DISPATCH_TEST_DATABASE_URL;
if (!url || !/^elevator_dispatch_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set DISPATCH_TEST_DATABASE_URL to a dedicated elevator_dispatch_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production
process.env.NOTIFY_LOG_QUIET = "true";
delete process.env.NOTIFY_DRIVER;

let db: typeof import("../lib/db");
let tk: typeof import("../lib/tickets-db");
let dp: typeof import("../lib/dispatch");
let parts: typeof import("../lib/parts");
let pq: typeof import("../lib/parts-quote");
let portal: typeof import("../lib/portal-data");
let notify: typeof import("../lib/notify");
const run = promisify(execFile);
const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
const q = (sql: string, p: unknown[] = []) => db.db.query(sql, p);
const one = async (sql: string, p: unknown[] = []) => (await q(sql, p)).rows[0];
const n = async (sql: string, p: unknown[] = []) => (await one(`select count(*)::int as n from ${sql}`, p)).n as number;
const status = (s: number) => ({ status: s });
const TABLES = ["spare_parts", "part_stock_movements", "ticket_dispatch_events", "ticket_part_usages", "ticket_escalations"];
const MIN = 60_000;
let DEF: string, OTHER: string, client: string, building: string, elevator: string, tech: string, tech2: string, lead: string, boss: string;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  DEF = await useDefaultTenant(setup);
  OTHER = (await setup.query(`select create_tenant('other', 'منشأة أخرى') as id`)).rows[0].id;
  db = await import("../lib/db"); tk = await import("../lib/tickets-db"); dp = await import("../lib/dispatch"); parts = await import("../lib/parts");
  pq = await import("../lib/parts-quote"); portal = await import("../lib/portal-data"); notify = await import("../lib/notify");
  await inDefaultTenant(async () => {
    const user = async (name: string, phone: string, role: string) => (await one(`insert into users (username, display_name, password_hash, role_id, phone) values ($1, $1, 'x', $2, $3) returning id`, [name, role, phone])).id as string;
    const role = async (name: string, perms: string) => (await one(`insert into roles (name, permissions) values ($1, $2::text[]) returning id`, [name, perms])).id as string;
    boss = await user("المدير", "0500000001", (await one(`select id from roles where is_admin limit 1`)).id);
    const t = await role("فني اختبار", "{tickets.view}");
    tech = await user("الفني", "0500000002", t); tech2 = await user("فني آخر", "0500000003", t);
    lead = await user("الموزّع", "0500000004", await role("موزّع اختبار", "{tickets.view,tickets.dispatch}"));
    await user("محاسب", "0500000005", await role("محاسب اختبار", "{purchases.view}"));
  });
});
beforeEach(async () => {
  delete process.env.NOTIFY_DRIVER;
  await setup.query("truncate tickets, spare_parts, documents, clients, user_notifications cascade");   // cleanup is an admin action
  client = (await one(`insert into clients (name, phone) values ('عميل الاختبار', '0551112222') returning id`)).id;
  building = (await one(`insert into buildings (client_id, name, label) values ($1, 'العزيزية', 'برج 1') returning id`, [client])).id;
  elevator = (await one(`insert into elevators (building_id, name_or_number) values ($1, 'مصعد 1') returning id`, [building])).id;
});
after(async () => { await setup.end(); await db?.endPool(); });

const ticket = async (o: { priority?: TicketPriority; ago?: number; receiver?: string } = {}) => {
  const t = await tk.createTicket(tk.checkTicketInput({ clientId: client, client: "عميل الاختبار", location: "العزيزية", description: "المصعد متوقف", priority: o.priority ?? "normal", reporterPhone: "", receiverUserId: o.receiver ?? tech, elevatorId: elevator }), boss);
  if (o.ago) await q(`update tickets set sla_started_at = now() - $2 * interval '1 minute' where id = $1`, [t.id, o.ago]);
  return t;
};
const get = (id: string) => tk.readTicket(db.db, id);
let seq = 0;
const part = async (stock = 0, o: Partial<{ price: number; cost: number | null; min: number; name: string }> = {}) => {
  const id = await parts.createPart(partSchema.parse({ code: `P-${++seq}`, name: o.name ?? "كرت تحكم", unit: "قطعة", unitPrice: o.price ?? 100, unitCost: o.cost ?? null, minStock: o.min ?? 0 }), boss);
  if (stock) await parts.addMovement(id, { kind: "receipt", quantity: stock, note: "" }, boss);
  return id;
};
const bal = async (id: string) => { const b = await one(`select on_hand::float8 h, reserved::float8 r, available::float8 a, low from part_stock_balances where part_id = $1`, [id]); return [b.h, b.r, b.a]; };
const notices = async (user: string) => (await q(`select title, href from user_notifications where user_id = $1 and kind = 'ticket.escalation' order by created_at, id`, [user])).rows;
const settle = (list: PromiseSettledResult<unknown>[]) => [list.filter((x) => x.status === "fulfilled").length, list.filter((x) => x.status === "rejected").map((x) => (x as PromiseRejectedResult).reason.status)] as const;

/* ---------------- schema ---------------- */
test("the five tables force RLS with insert_tenant_id() and composite tenant keys; the balance view runs as its caller", async () => {
  const { rows } = await setup.query(
    `select c.relname, c.relforcerowsecurity f, (select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum where d.adrelid = c.oid and a.attname = 'tenant_id') def,
            (select array_agg(conname::text) from pg_constraint k where k.conrelid = c.oid and k.contype = 'f' and k.confrelid <> 'tenants'::regclass and array_length(k.conkey, 1) < 2) single
       from pg_class c where c.relname = any($1)`, [TABLES]);
  assert.equal(rows.length, 5);
  for (const r of rows) assert.deepEqual([r.f, r.def, r.single], [true, "insert_tenant_id()", null], r.relname);
  assert.deepEqual((await setup.query(`select reloptions from pg_class where relname = 'part_stock_balances'`)).rows[0].reloptions, ["security_invoker=true"]);
  // the stock ledger and the dispatch log are append-only for the application role
  await part(5);
  await assert.rejects(q(`update part_stock_movements set quantity = 99`), /permission denied/);
  await assert.rejects(q(`delete from part_stock_movements`), /permission denied/);
  await assert.rejects(q(`delete from ticket_dispatch_events`), /permission denied/);
});

test("another tenant sees none of it and cannot attach to it", async () => {
  const t = await ticket({ ago: 300 }), p = await part(5);
  await parts.reservePart(t.id, { partId: p, quantity: 1 }, tech); await dp.dispatchTicket(t.id, { action: "note", note: "سر" }, tech); await dp.queueEscalations();
  for (const x of TABLES) assert.ok(await n(x) > 0, x);
  await db.withTenant(OTHER, async () => {
    for (const x of [...TABLES, "part_stock_balances"]) assert.equal(await n(x), 0, x);
    await assert.rejects(parts.reservePart(t.id, { partId: p, quantity: 1 }, boss), status(404));
    await assert.rejects(parts.addMovement(p, { kind: "receipt", quantity: 1, note: "" }, boss), status(404));
    await assert.rejects(dp.dispatchTicket(t.id, { action: "acknowledge" }, boss), status(404));
    await assert.rejects(q(`insert into part_stock_movements (part_id, kind, quantity) values ($1, 'receipt', 1)`, [p]), { code: "23503" });
    await assert.rejects(q(`insert into spare_parts (tenant_id, code, name) values ($1, 'x', 'x')`, [DEF]), /row-level security|42501/);
  });
});

test("migration 012 fills the new timestamps of older tickets from their history, once", async () => {
  const mk = async (history: object, o: { status: string; reopen?: number }) => (await one(`insert into tickets (client, description, history, status, reopen_count, created_at) values ('ع', 'و', $1, $2, $3, '2026-01-01T08:00Z') returning id`, [JSON.stringify(history), o.status, o.reopen ?? 0])).id;
  const open = await mk({ open: "2026-01-01T08:00:00Z" }, { status: "open" });
  const done = await mk({ open: "2026-01-01T08:00:00Z", visited: "2026-01-01T09:00:00Z", processed: "2026-01-01T10:00:00Z" }, { status: "processed" });
  const phone = await mk({ open: "2026-01-02T08:00:00Z", resolved: "2026-01-02T09:00:00Z" }, { status: "resolved", reopen: 1 });
  await setup.query(`delete from data_migrations where name like '012%'`);
  const sql = readFileSync("db/migrations/012_dispatch_parts_escalations.sql", "utf8");
  await setup.query(sql);
  const iso = async (id: string) => { const t = await get(id); return [t.slaStartedAt, t.acknowledgedAt, t.arrivedAt].map((x) => x?.slice(0, 13) ?? null); };
  assert.deepEqual(await iso(open), ["2026-01-01T08", null, null]);
  assert.deepEqual(await iso(done), ["2026-01-01T08", "2026-01-01T09", "2026-01-01T09"]);
  assert.deepEqual(await iso(phone), ["2026-01-02T08", "2026-01-02T09", null]);
  await q(`update tickets set acknowledged_at = null, arrived_at = null where id = $1`, [done]);
  await setup.query(sql);
  assert.deepEqual((await iso(done)).slice(1), [null, null], "a re-run does not touch tickets again");
});

/* ---------------- triage and timestamps ---------------- */
test("acknowledge, arrive and resolve stamp their times once and are logged with who did them", async () => {
  const t = await ticket();
  assert.deepEqual([t.acknowledgedAt, t.arrivedAt, t.escalation], [null, null, 0]);
  const [a, b] = await Promise.all([dp.dispatchTicket(t.id, { action: "acknowledge" }, tech), dp.dispatchTicket(t.id, { action: "acknowledge" }, tech2)]);
  assert.ok(a.acknowledgedAt); assert.equal(a.acknowledgedAt, b.acknowledgedAt, "simultaneous presses keep the first time");
  const arrived = await dp.dispatchTicket(t.id, { action: "arrive" }, tech);
  assert.deepEqual([arrived.status, arrived.acknowledgedAt], ["visited", a.acknowledgedAt]);
  assert.equal(arrived.arrivedAt, arrived.history.visited);
  assert.equal((await dp.dispatchTicket(t.id, { action: "arrive" }, tech2)).arrivedAt, arrived.arrivedAt);
  await tk.setTicketStatus(t.id, "resolved", tech);
  const r = await one(`select resolved_at, completed_at from tickets where id = $1`, [t.id]);
  assert.ok(r.resolved_at); assert.deepEqual(r.resolved_at, r.completed_at);
  const log = await dp.ticketLog(t.id);
  assert.deepEqual(log.events.map((e) => e.kind).reverse(), ["acknowledged", "arrived", "status"]);
  assert.ok(["الفني", "فني آخر"].includes(log.events.at(-1)!.by));
  await assert.rejects(dp.dispatchTicket(t.id, { action: "acknowledge" }, tech), status(409));
  assert.ok(await dp.dispatchTicket(t.id, { action: "note", note: "متابعة بعد الإغلاق" }, tech), "notes stay possible");
});

test("the existing ticket board keeps the timestamps right: visit implies acknowledged, back to open clears arrival, reopening restarts the clock", async () => {
  const t = await ticket({ ago: 100 });
  const v = await tk.setTicketStatus(t.id, "visited", tech);
  assert.ok(v.acknowledgedAt && v.arrivedAt);
  const back = await tk.setTicketStatus(t.id, "open", tech);
  assert.deepEqual([back.acknowledgedAt, back.arrivedAt, back.slaStartedAt], [v.acknowledgedAt, null, v.slaStartedAt], "a drag back does not reset the deadline");
  await tk.setTicketStatus(t.id, "resolved", tech);
  const again = await tk.setTicketStatus(t.id, "open", tech);
  assert.deepEqual([again.acknowledgedAt, again.arrivedAt, again.reopenCount], [null, null, 1]);
  assert.ok(Date.now() - Date.parse(again.slaStartedAt) < 10_000);
  assert.equal((await one(`select resolved_at from tickets where id = $1`, [t.id])).resolved_at, null);
  await assert.rejects(q(`update tickets set arrived_at = now(), acknowledged_at = null where id = $1`, [t.id]), { code: "23514" });
});

test("SLA states: milestones, deadlines and levels at 100%, 150% and 200% of the target", () => {
  const start = "2026-05-01T00:00:00.000Z", at = (m: number) => Date.parse(start) + m * MIN;
  const t = { status: "open", priority: "high", acknowledgedAt: null, slaStartedAt: start } as const, target = SLA_MINUTES.high.acknowledge;
  assert.deepEqual([target - 1, target, target * 1.5, target * 2, target * 50].map((m) => slaOf(t, at(m))!.level), [0, 1, 2, 3, 3]);
  assert.equal(slaOf(t, at(target - 5))!.minutesLeft, 5);
  assert.equal(slaOf({ ...t, acknowledgedAt: start }, at(target * 2))!.milestone, "arrive");
  assert.deepEqual((["visited", "processed", "awaiting_quote", "resolved"] as const).map((s) => pendingMilestone({ status: s, acknowledgedAt: start })), ["resolve", "resolve", null, null]);
  assert.equal(durationLabel(45), "45 دقيقة"); assert.equal(durationLabel(-190), "3 ساعات و10 دقائق"); assert.equal(durationLabel(52 * 60), "يومان و4 ساعات");
});

test("time spent waiting for the customer on a quote is not counted against the resolution target", async () => {
  const t = await ticket({ ago: 60 });
  await tk.setTicketStatus(t.id, "visited", tech); await tk.setTicketStatus(t.id, "awaiting_quote", tech);
  await q(`update tickets set sla_started_at = now() - interval '11 days', history = jsonb_set(history, '{awaiting_quote}', to_jsonb((now() - interval '10 days')::text)) where id = $1`, [t.id]);
  assert.equal(await dp.queueEscalations(), 0, "no escalation while waiting");
  const back = await tk.setTicketStatus(t.id, "processed", tech), days = (Date.now() - Date.parse(back.slaStartedAt)) / 864e5;
  assert.ok(Math.abs(days - 1) < 0.01, String(days));
});

/* ---------------- escalations ---------------- */
test("the hourly check escalates each breach once per level, notifying L1, then dispatchers, then management", async () => {
  const t = await ticket({ priority: "high", ago: 31 });
  assert.equal(await dp.queueEscalations(), 1); assert.equal(await dp.queueEscalations(), 0, "a re-run repeats nothing");
  assert.deepEqual([(await notices(tech)).length, (await notices(tech2)).length, (await notices(lead)).length, (await notices(boss)).length], [1, 0, 0, 0]);
  assert.match((await notices(tech))[0].title, new RegExp(`#${t.number} \\(المستوى الأول\\): تأخر الاستلام`));
  const now = Date.now();
  assert.equal(await dp.queueEscalations(now + 15 * MIN), 1); assert.equal((await notices(lead)).length, 1); assert.equal((await notices(boss)).length, 0);
  assert.equal(await dp.queueEscalations(now + 40 * MIN), 1); assert.equal((await notices(boss)).length, 1);
  assert.equal(await dp.queueEscalations(now + 900 * MIN), 0, "management is the last level");
  assert.equal((await get(t.id)).escalation, 3);
  // acknowledged: the next milestone is measured on its own
  await dp.dispatchTicket(t.id, { action: "acknowledge" }, tech);
  assert.equal(await dp.queueEscalations(now), 0);
  assert.equal(await dp.queueEscalations(now + 215 * MIN), 1);
  assert.deepEqual((await q(`select reason, level from ticket_escalations order by created_at, level`)).rows.at(-1), { reason: "arrive", level: 1 });
});

test("a ticket first seen very late goes straight to management with one row; two jobs at once still notify once", async () => {
  await ticket({ priority: "critical", ago: 500 });
  const r = await Promise.all([dp.queueEscalations(), dp.queueEscalations(), dp.queueEscalations()]);
  assert.equal(r.reduce((a, b) => a + b, 0), 1);
  assert.deepEqual((await q(`select level from ticket_escalations`)).rows, [{ level: 3 }]);
  for (const u of [tech, lead, boss]) assert.equal((await notices(u)).length, 1);
});

test("many breaches make one digest per person; reopening starts a new escalation cycle", async () => {
  const a = await ticket({ priority: "high", ago: 35 }); await ticket({ priority: "high", ago: 35 }); await ticket({ priority: "high", ago: 35, receiver: tech2 });
  assert.equal(await dp.queueEscalations(), 3);
  assert.deepEqual((await notices(tech)).map((x) => x.title), ["تصعيد بلاغين (المستوى الأول): تأخر الاستلام 2"]); assert.equal((await notices(tech2)).length, 1);
  await tk.setTicketStatus(a.id, "resolved", tech);
  const re = await tk.setTicketStatus(a.id, "open", tech);
  assert.equal(re.escalation, 0); assert.equal(await dp.queueEscalations(), 0);
  await dp.queueEscalations(Date.now() + 31 * MIN);
  assert.deepEqual((await q(`select cycle, level from ticket_escalations where ticket_id = $1 order by cycle`, [a.id])).rows, [{ cycle: 0, level: 1 }, { cycle: 1, level: 1 }], "the same level can be raised again after reopening");
  assert.deepEqual((await dp.ticketLog(a.id)).escalations.map((x) => x.past).sort(), [false, true]);
});

test("recipients: portal tickets without a receiver reach everyone who follows tickets; missing dispatchers fall back to management", () => {
  const u = (id: string, o: object) => ({ id, phone: null, admin: false, view: false, dispatch: false, ...o });
  const team = [u("a", { admin: true }), u("t", { view: true }), u("s", { view: true }), u("x", {})];
  assert.deepEqual(dp.recipientsOf({ receiver: null, level: 1 }, team), ["t", "s"]);
  assert.deepEqual(dp.recipientsOf({ receiver: "t", level: 1 }, team), ["t"]);
  assert.deepEqual(dp.recipientsOf({ receiver: "x", level: 1 }, team), ["t", "s"], "a receiver who no longer follows tickets is skipped");
  assert.deepEqual(dp.recipientsOf({ receiver: "t", level: 2 }, team), ["t", "a"]);
  assert.deepEqual(dp.recipientsOf({ receiver: null, level: 1 }, [team[0]]), ["a"]);
});

test("manual escalation needs a reason, happens once per level, and does not notify the person who raised it", async () => {
  const t = await ticket();
  assert.equal(dispatchActionSchema.safeParse({ action: "escalate", level: 2, note: "  " }).success, false);
  assert.equal(dispatchActionSchema.safeParse({ action: "escalate", level: 4, note: "س" }).success, false);
  const r = settle(await Promise.allSettled([1, 2].map(() => dp.dispatchTicket(t.id, { action: "escalate", level: 3, note: "العميل غاضب" }, lead))));
  assert.deepEqual(r, [1, [409]]);
  assert.deepEqual([(await notices(tech)).length, (await notices(lead)).length, (await notices(boss)).length], [1, 0, 1]);
  assert.match((await notices(boss))[0].title, /العميل غاضب/); assert.equal((await get(t.id)).escalation, 3);
});

test("SMS goes through lib/notify.ts once per person; a failure is retried, never duplicated", async () => {
  process.env.NOTIFY_DRIVER = "log";
  await ticket({ priority: "high", ago: 50 });
  await dp.queueEscalations();
  const from = notify.devOutbox().length;
  const [a, b] = await Promise.all([dp.deliverEscalationSms(), dp.deliverEscalationSms()]);
  assert.equal(a + b, 2); assert.equal(await dp.deliverEscalationSms(), 0);
  assert.deepEqual(notify.devOutbox().slice(from).map((m) => m.to).sort(), ["0500000002", "0500000004"]);
  assert.equal((await one(`select sms_status s from ticket_escalations`)).s, "sent");
  await q(`update ticket_escalations set sms_status = 'failed', sms_attempts = $1`, [dp.MAX_SMS_ATTEMPTS]);
  assert.equal(await dp.deliverEscalationSms(), 0, "gives up after the limit");
});

test("the job covers active tenants, skips suspended ones, and runs from the existing hourly runner", async () => {
  const other = async () => db.withTenant(OTHER, async () => { await q(`insert into tickets (client, description, priority, sla_started_at) values ('ع', 'و', 'critical', now() - interval '1 day')`); });
  await other(); await ticket({ priority: "critical", ago: 500 });
  await setup.query(`update tenants set status = 'suspended' where id = $1`, [OTHER]);
  try {
    const { stdout } = await run("node", ["scripts/generate-visits.mjs"], { env: { ...process.env } });
    assert.match(stdout, /ticket-escalations: تصعيدات 1،/); assert.match(stdout, /renewal-reminders:/);
    assert.equal(await db.withTenant(OTHER, () => n("ticket_escalations")), 0);
  } finally { await setup.query(`update tenants set status = 'active' where id = $1`, [OTHER]); }
  const rows = await dp.runEscalationJob();
  assert.deepEqual([rows.find((r) => r.tenantId === OTHER)?.escalated, rows.find((r) => r.tenantId === DEF)?.escalated], [1, 0]);
});

/* ---------------- stock ---------------- */
test("stock: receipts, adjustments with a reason, low-stock flag, unique codes, and cost hidden unless allowed", async () => {
  const p = await part(10, { min: 4, cost: 60 });
  await parts.addMovement(p, { kind: "adjustment", quantity: -7, note: "تالف" }, boss);
  assert.deepEqual(await bal(p), [3, 0, 3]);
  const [row] = await parts.listParts(false); assert.deepEqual([row.low, "unitCost" in row], [true, false]); assert.equal((await parts.listParts(true))[0].unitCost, 60);
  await assert.rejects(parts.addMovement(p, { kind: "adjustment", quantity: -4, note: "خطأ" }, boss), status(409));
  assert.equal(movementSchema.safeParse({ kind: "adjustment", quantity: -1 }).success, false); assert.equal(movementSchema.safeParse({ kind: "receipt", quantity: -1 }).success, false);
  for (const v of [0, -1, 0.001, NaN]) assert.equal(usageSchema.safeParse({ partId: p, quantity: v }).success, false, String(v));
  assert.equal(usageSchema.safeParse({ partId: p, quantity: 1.15 }).success, true);
  await assert.rejects(parts.createPart(partSchema.parse({ code: row.code.toLowerCase(), name: "مكرر", unit: "قطعة", unitPrice: 1, minStock: 0 }), boss), status(409));
  const { unitCost: _hidden, ...edit } = partSchema.parse({ code: row.code, name: "اسم جديد", unit: "قطعة", unitPrice: 5, minStock: 1 }); void _hidden;
  await parts.updatePart(p, edit); assert.deepEqual([(await parts.listParts(true))[0].unitCost, (await parts.listParts(true))[0].name], [60, "اسم جديد"], "an editor who cannot see cost does not erase it");
});

test("reserve, consume, release and return move the balances and are safe to repeat", async () => {
  const t = await ticket(), p = await part(5);
  const a = (await parts.reservePart(t.id, { partId: p, quantity: 3 }, tech)).id; assert.deepEqual(await bal(p), [5, 3, 2]);
  await assert.rejects(parts.reservePart(t.id, { partId: p, quantity: 2.5 }, tech), status(409));
  await assert.rejects(parts.addMovement(p, { kind: "adjustment", quantity: -3, note: "جرد" }, boss), status(409), "reserved stock cannot be written off");
  await Promise.all([1, 2, 3].map(() => parts.settleUsage(t.id, a, "consume", tech)));
  assert.deepEqual(await bal(p), [2, 0, 2]); assert.equal(await n(`part_stock_movements where kind = 'consume'`), 1, "a double press consumes once");
  await assert.rejects(parts.settleUsage(t.id, a, "release", tech), status(409));
  await Promise.all([1, 2].map(() => parts.settleUsage(t.id, a, "return", tech))); assert.deepEqual(await bal(p), [5, 0, 5]);
  const b = (await parts.reservePart(t.id, { partId: p, quantity: 5 }, tech)).id; await parts.settleUsage(t.id, b, "release", tech); assert.deepEqual(await bal(p), [5, 0, 5]);
  await assert.rejects(parts.settleUsage((await ticket()).id, b, "release", tech), status(404), "a usage belongs to its ticket");
  assert.deepEqual((await parts.partMovements(p)).map((m) => [m.kind, m.quantity, m.ticketNumber]), [["return", 3, t.number], ["consume", -3, t.number], ["receipt", 5, null]]);
});

test("concurrency: twelve requests for the last five units never oversell, across different tickets", async () => {
  const p = await part(5), tickets = await Promise.all(Array.from({ length: 12 }, () => ticket()));
  const [won, lost] = settle(await Promise.allSettled(tickets.map((t) => parts.reservePart(t.id, { partId: p, quantity: 1 }, tech))));
  assert.deepEqual([won, lost.length, new Set(lost)], [5, 7, new Set([409])]); assert.deepEqual(await bal(p), [5, 5, 0]);
  // a reservation racing with a stock write-off: exactly one wins
  const p2 = await part(1), r = settle(await Promise.allSettled([parts.reservePart(tickets[0].id, { partId: p2, quantity: 1 }, tech), parts.addMovement(p2, { kind: "adjustment", quantity: -1, note: "تالف" }, boss)]));
  assert.deepEqual(r, [1, [409]]);
});

test("the database itself refuses negative stock, even for writes that skip the library", async () => {
  const t = await ticket(), p = await part(1);
  await assert.rejects(q(`insert into part_stock_movements (part_id, kind, quantity, note) values ($1, 'adjustment', -2, 'x')`, [p]), { code: "P0012" });
  const raw = settle(await Promise.allSettled(Array.from({ length: 6 }, () => q(`insert into ticket_part_usages (ticket_id, part_id, quantity) values ($1, $2, 1)`, [t.id, p]))));
  assert.equal(raw[0], 1); assert.deepEqual(await bal(p), [1, 1, 0]);
});

test("a ticket cannot be closed while parts are reserved; closed tickets take no parts; deleting a ticket frees reservations and keeps the ledger", async () => {
  const t = await ticket(), p = await part(4), keep = (await parts.reservePart(t.id, { partId: p, quantity: 1 }, tech)).id;
  await assert.rejects(tk.setTicketStatus(t.id, "resolved", tech), status(409)); assert.equal((await get(t.id)).status, "open");
  await parts.settleUsage(t.id, keep, "consume", tech); await tk.setTicketStatus(t.id, "resolved", tech);
  await assert.rejects(parts.reservePart(t.id, { partId: p, quantity: 1 }, tech), status(409));
  const u = await ticket(); await parts.reservePart(u.id, { partId: p, quantity: 2 }, tech); assert.deepEqual(await bal(p), [3, 2, 1]);
  await tk.deleteTicket(u.id); await tk.deleteTicket(t.id); assert.deepEqual(await bal(p), [3, 0, 3]);
  await q(`update spare_parts set active = false where id = $1`, [p]); await assert.rejects(parts.reservePart((await ticket()).id, { partId: p, quantity: 1 }, tech), status(409));
});

/* ---------------- quote bridge ---------------- */
const quoteOf = async (id: string) => { const d = await one(`select subtotal::float8 s, vat_amount::float8 v, total::float8 t, status from documents where id = $1`, [id]); return { ...d, items: (await q(`select description, quantity::float8 as qty, unit_price::float8 as price, unit_cost::float8 as cost from document_items where document_id = $1 order by position`, [id])).rows }; };
test("ticket parts become draft quote lines once: repeats add nothing, new parts are appended, totals stay right", async () => {
  const t = await ticket(), a = await part(10, { price: 100, cost: 70, name: "كرت" }), b = await part(10, { price: 50, name: "حساس" });
  await assert.rejects(pq.quoteTicketParts(t.id, boss, true), status(400));
  const ids = await Promise.all([1, 2].map(() => parts.reservePart(t.id, { partId: a, quantity: 1 }, tech)));
  await parts.settleUsage(t.id, ids[0].id, "consume", tech);
  const rs = await Promise.all([1, 2, 3].map(() => pq.quoteTicketParts(t.id, boss, true)));
  assert.equal(new Set(rs.map((r) => r.id)).size, 1); assert.equal(rs.filter((r) => !r.existing).length, 1); assert.equal(await n(`documents where doc_type = 'quote'`), 1);
  let d = await quoteOf(rs[0].id);
  assert.deepEqual(d.items.map((i: { qty: number; price: number; cost: number }) => [i.qty, i.price, i.cost]), [[2, 100, 70]]); assert.deepEqual([d.status, d.s, d.v, d.t], ["draft", 200, 30, 230]);
  assert.equal((await get(t.id)).quote?.docId, rs[0].id);
  const c = await parts.reservePart(t.id, { partId: b, quantity: 3 }, tech), gone = await parts.reservePart(t.id, { partId: b, quantity: 1 }, tech); await parts.settleUsage(t.id, gone.id, "release", tech);
  await assert.rejects(pq.quoteTicketParts(t.id, boss, false), status(403), "appending edits an existing draft");
  await q(`update documents set meta = meta || '{"discount": 50}' where id = $1`, [rs[0].id]);
  assert.deepEqual((await Promise.all([1, 2].map(() => pq.quoteTicketParts(t.id, boss, true)))).map((r) => r.added).sort(), [0, 1]);
  d = await quoteOf(rs[0].id); assert.equal(d.items.length, 2); assert.deepEqual([d.s, d.v, d.t], [300, 45, 345], "discount and VAT are recomputed");
  assert.ok((await parts.ticketParts(t.id)).find((x) => x.id === c.id)!.quoted);
  // a line the user removed does not come back
  await q(`delete from document_items where document_id = $1 and unit_price = 50`, [rs[0].id]); assert.equal((await pq.quoteTicketParts(t.id, boss, true)).added, 0);
});

test("a confirmed quote is never changed; deleting the draft allows a new one", async () => {
  const t = await ticket(), p = await part(10); await parts.reservePart(t.id, { partId: p, quantity: 1 }, tech);
  const first = await pq.quoteTicketParts(t.id, boss, true);
  await q(`delete from documents where id = $1`, [first.id]);
  const second = await pq.quoteTicketParts(t.id, boss, true); assert.notEqual(second.id, first.id); assert.equal(second.existing, false);
  await setup.query(`update documents set status = 'confirmed', serial_number = 'Q-1' where id = $1`, [second.id]);
  assert.deepEqual(await pq.quoteTicketParts(t.id, boss, true), { id: second.id, existing: true, added: 0 });
  await parts.reservePart(t.id, { partId: p, quantity: 1 }, tech);
  await assert.rejects(pq.quoteTicketParts(t.id, boss, true), status(409)); assert.equal((await quoteOf(second.id)).items.length, 1);
});

/* ---------------- portal boundary ---------------- */
test("the portal shows nothing internal: no notes, escalations, parts, assignment or re-triaged priority", async () => {
  const pu = (await one(`insert into portal_users (client_id, name, phone, password_hash) values ($1, 'المالك', '0559998877', 'x') returning id`, [client])).id;
  await q(`insert into portal_building_access (portal_user_id, building_id) values ($1, $2)`, [pu, building]);
  const me = { id: pu, tenantId: DEF, clientId: client, clientName: "عميل الاختبار", name: "المالك", phone: "0559998877", canViewFinance: false };
  const { id } = await portal.createBreakdown(me, { elevatorId: elevator, priority: "critical", description: "شخص محتجز" });
  const p = await part(3, { name: "قطعة سرية" });
  await dp.dispatchTicket(id, { action: "note", note: "ملاحظة سرية" }, lead); await dp.dispatchTicket(id, { action: "priority", priority: "high" }, lead); await dp.dispatchTicket(id, { action: "priority", priority: "normal" }, lead);
  await dp.dispatchTicket(id, { action: "escalate", level: 3, note: "تصعيد سري" }, lead); await parts.reservePart(id, { partId: p, quantity: 1 }, tech); await dp.dispatchTicket(id, { action: "arrive" }, tech);
  const rows = await portal.portalTickets(me), text = JSON.stringify([rows, await portal.portalBuildings(me)]);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["building", "completedAt", "createdAt", "description", "elevator", "id", "number", "priority", "status"]);
  assert.deepEqual([rows[0].priority, rows[0].status], ["critical", "visited"], "the customer keeps the priority they reported");
  for (const s of ["سري", "تصعيد", "الموزّع", "الفني"]) assert.ok(!text.includes(s), s);
  for (const f of ["app/portal/breakdowns/page.tsx", "lib/portal-types.ts"]) assert.doesNotMatch(readFileSync(f, "utf8"), /dispatch|escalation|part_usages|lib\/parts/);
  assert.equal((await get(id)).priority, "normal");
});
