import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.BALANCES_TEST_DATABASE_URL;
if (!url || !/^elevator_balances_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set BALANCES_TEST_DATABASE_URL to a dedicated elevator_balances_test_* database; its schema will be reset.");
process.env.DATABASE_URL = url;

let db: typeof import("../lib/db");
let bal: typeof import("../lib/balances");
let ledger: typeof import("../lib/ledger");
let tracking: typeof import("../lib/tracking");
let quoteTracking: typeof import("../lib/quote-tracking");
let finance: typeof import("../lib/finance");
let dashboard: typeof import("../lib/dashboard");
let reports: typeof import("../lib/reports");
let notices: typeof import("../lib/notifications");
let auth: typeof import("../lib/auth");
let importer: typeof import("../lib/contract-import");
let importFormat: typeof import("../lib/contract-import-format");
let labels: typeof import("../lib/tracking-labels");
type SessionUser = import("../lib/permissions").SessionUser;

const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
const PW = "Opening-Pass-9";
let clientId: string, adminUser: SessionUser, openingUser: SessionUser, plainUser: SessionUser;
let seq = 0;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  db = await import("../lib/db");
  bal = await import("../lib/balances");
  ledger = await import("../lib/ledger");
  tracking = await import("../lib/tracking");
  quoteTracking = await import("../lib/quote-tracking");
  finance = await import("../lib/finance");
  dashboard = await import("../lib/dashboard");
  reports = await import("../lib/reports");
  notices = await import("../lib/notifications");
  auth = await import("../lib/auth");
  importer = await import("../lib/contract-import");
  importFormat = await import("../lib/contract-import-format");
  labels = await import("../lib/tracking-labels");
  clientId = (await db.pool.query(`insert into clients (name) values ('عميل الأرصدة') returning id`)).rows[0].id;
  const hash = await auth.hashPassword(PW);
  const mk = async (name: string, perms: string[], admin = false): Promise<SessionUser> => {
    const role = admin ? (await db.pool.query(`select id, name, permissions from roles where is_admin limit 1`)).rows[0]
      : (await db.pool.query(`insert into roles (name, permissions) values ($1, $2) returning id, name, permissions`, [`r-${name}`, perms])).rows[0];
    const u = (await db.pool.query(`insert into users (username, display_name, password_hash, role_id) values ($1,$1,$2,$3) returning id`, [name, hash, role.id])).rows[0];
    return { id: u.id, username: name, displayName: name, roleId: role.id, roleName: role.name, isAdmin: admin, permissions: role.permissions ?? [] };
  };
  adminUser = await mk("boss", [], true);
  openingUser = await mk("accountant", ["payments.manage", "payments.opening"]);
  plainUser = await mk("clerk", ["payments.manage"]);
});
after(async () => { await setup.end(); await db?.pool.end(); });

/* ---------- helpers ---------- */
async function contract(subtotal: number, opts: { vat?: number; state?: string; plan?: number } = {}): Promise<string> {
  const id = randomUUID(), vat = opts.vat ?? 15;
  await db.pool.query(`insert into documents (id, root_id, doc_type, status, client_id, title, subtotal, vat_rate, vat_amount, total, serial_number)
                       values ($1,$1,'contract','draft',$2,'عقد',$3,$4,0,$3,$5)`, [id, clientId, subtotal, vat, `C-${++seq}`]);
  await db.pool.query(`update documents set status = 'confirmed', confirmed_at = now() where id = $1`, [id]);
  if (opts.state || opts.plan) await db.pool.query(`insert into contract_tracking (root_id, state, installments_total) values ($1, $2, $3)`, [id, opts.state ?? "active", opts.plan ?? null]);
  return id;
}
async function quote(subtotal: number, opts: { vat?: number; status?: string } = {}): Promise<string> {
  const id = randomUUID(), vat = opts.vat ?? 15, vatAmt = Math.round(subtotal * vat) / 100;
  await db.pool.query(`insert into documents (id, root_id, doc_type, status, client_id, title, subtotal, vat_rate, vat_amount, total, serial_number)
                       values ($1,$1,'quote','draft',$2,'عرض',$3,$4,$5,$6,$7)`, [id, clientId, subtotal, vat, vatAmt, subtotal + vatAmt, `Q-${++seq}`]);
  await db.pool.query(`update documents set status = 'confirmed', confirmed_at = now() where id = $1`, [id]);
  await db.pool.query(`insert into quote_tracking (root_id, status) values ($1, $2)`, [id, opts.status ?? "approved"]);
  return id;
}
const claim = async (kind: "contract" | "quote", root: string, amount: number) => (await ledger.createInvoice({ claimType: kind, referenceId: root, amount }, adminUser.id)).id;
const receive = (invoiceId: string, amount: number) => ledger.recordPayment({ invoiceId, amount }, adminUser.id);
const view = async (kind: "contract" | "quote", root: string) => (await db.pool.query(`select * from ${kind}_balances where root_id = $1`, [root])).rows[0];
const num = (v: unknown) => Number(v);

/* ---------- 1) migrations 058 (VAT inference on old claims) and 065 (legacy shims dropped) ---------- */

test("migration 058 one-time step: old claims are classified as VAT-inclusive or VAT-free; runs once", async () => {
  const q = (sql: string, p: unknown[] = []) => db.pool.query(sql, p);
  // Recreate the pre-058 shape for claims: VAT columns empty and unconstrained, no trigger, one-time step not yet run
  await q(`alter table invoices alter column net_amount drop not null, alter column vat_rate drop not null, alter column vat_amount drop not null`);
  await q(`alter table invoices drop constraint invoices_vat_split_chk`);
  await q(`alter table invoices disable trigger trg_invoices_vat_split`);
  await q(`delete from data_migrations where name = '058_payment_ledger'`);
  const oldClaim = async (root: string, amount: number, received: number, quoteRoot: string | null = null) => {
    const inv = (await q(`insert into invoices (client_id, contract_root_id, quote_root_id, amount) values ($1,$2,$3,$4) returning id`, [clientId, quoteRoot ? null : root, quoteRoot, amount])).rows[0].id;
    if (received > 0) await q(`insert into payments (invoice_id, client_id, amount) values ($1,$2,$3)`, [inv, clientId, received]);
    return inv;
  };
  // value 1000 ex VAT, 15% → billable 1150
  const c2 = await contract(1000); await oldClaim(c2, 1000, 1000);   // claimed & received ex VAT → vat 0, partial
  const c3 = await contract(1000); await oldClaim(c3, 1150, 1150);   // received incl. VAT → gross, paid
  const c4 = await contract(1000); await oldClaim(c4, 1000, 400);    // partly received ex VAT → vat 0, partial
  const c9 = await contract(1000); await oldClaim(c9, 575, 575); await oldClaim(c9, 575, 0); // gross instalments (sum > value) → gross
  const qid = await quote(1000); await oldClaim(qid, 1150, 500, qid); // quote claims are always VAT-inclusive
  await q(`alter table invoices enable trigger trg_invoices_vat_split`);

  await q(readFileSync("db/migrations/058_payment_ledger.sql", "utf8"));

  const rates = async (root: string) => (await q(`select vat_rate, net_amount, vat_amount from invoices where contract_root_id = $1 or quote_root_id = $1 order by amount`, [root])).rows
    .map((r) => [num(r.vat_rate), num(r.net_amount), num(r.vat_amount)]);
  assert.deepEqual(await rates(c2), [[0, 1000, 0]]);
  assert.deepEqual(await rates(c3), [[15, 1000, 150]]);
  assert.deepEqual(await rates(c4), [[0, 1000, 0]]);
  assert.deepEqual(await rates(c9), [[15, 500, 75], [15, 500, 75]]);
  assert.deepEqual(await rates(qid), [[15, 1000, 150]]);
  assert.deepEqual([(await view("contract", c2)).payment, (await view("contract", c3)).payment, (await view("contract", c4)).payment], ["partial", "paid", "partial"]);
  assert.equal((await view("quote", qid)).payment, "partial");
  // constraints are back and the one-time step does not run again
  const cols = (await q(`select column_name, is_nullable from information_schema.columns where table_name = 'invoices' and column_name in ('net_amount','vat_rate','vat_amount') order by 1`)).rows;
  assert.ok(cols.every((c) => c.is_nullable === "NO"));
  await q(`update invoices set vat_rate = 15 where contract_root_id = $1`, [c2]);
  await q(readFileSync("db/migrations/058_payment_ledger.sql", "utf8"));
  assert.deepEqual(await rates(c2), [[15, 869.57, 130.43]], "re-running 058 does not reclassify");
  await q(`update invoices set vat_rate = 0 where contract_root_id = $1`, [c2]);
});

test("migration 065: legacy payment columns and the review table are gone; live fields and the instalment check remain", async () => {
  const q = (sql: string, p: unknown[] = []) => db.pool.query(sql, p);
  // an older database: legacy columns, the old two-column check, and the review table
  await q(`alter table contract_tracking add column payment_status text not null default 'unpaid', add column installments_paid int not null default 0`);
  await q(`alter table quote_tracking add column payment_status text not null default 'unpaid'`);
  await q(`alter table contract_tracking drop constraint contract_tracking_installments_chk`);
  await q(`alter table contract_tracking add constraint contract_tracking_installments_chk check ((installments_total is null or installments_total between 2 and 120) and installments_paid >= 0)`);
  await q(`create table payment_reconciliation (id bigint generated always as identity primary key, root_id uuid)`);
  const root = await contract(1000);
  await q(`insert into contract_tracking (root_id, payment_note, installments_total) values ($1, 'سيُسدَّد على دفعتين', 2)`, [root]);

  for (let run = 0; run < 2; run++) await q(readFileSync("db/migrations/065_drop_legacy_shims.sql", "utf8"));   // idempotent

  const has = async (table: string, col: string) => Number((await q(`select count(*) n from information_schema.columns where table_name = $1 and column_name = $2`, [table, col])).rows[0].n) > 0;
  assert.equal(await has("contract_tracking", "payment_status"), false);
  assert.equal(await has("contract_tracking", "installments_paid"), false);
  assert.equal(await has("quote_tracking", "payment_status"), false);
  assert.equal((await q(`select to_regclass('public.payment_reconciliation') t`)).rows[0].t, null);
  for (const [t, c] of [["contract_tracking", "payment_note"], ["contract_tracking", "installments_total"], ["contract_tracking", "remind_on"],
                        ["contract_tracking", "opening_paid"], ["contract_tracking", "opening_note"], ["quote_tracking", "opening_paid"]] as const)
    assert.ok(await has(t, c), `${t}.${c} kept`);
  assert.equal((await q(`select payment_note from contract_tracking where root_id = $1`, [root])).rows[0].payment_note, "سيُسدَّد على دفعتين", "payment note data kept");
  const def = (await q(`select pg_get_constraintdef(oid) d from pg_constraint where conname = 'contract_tracking_installments_chk'`)).rows[0].d;
  assert.doesNotMatch(def, /installments_paid/);
  await assert.rejects(q(`update contract_tracking set installments_total = 1 where root_id = $1`, [root]), /contract_tracking_installments_chk/, "the plan size is still checked");
});

/* ---------- 2) VAT split, halala rounding ---------- */

test("VAT split: net + vat = amount for every claim; SQL trigger and TS splitGross agree to the halala", async () => {
  const root = await contract(1000);
  let x = 12345;
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x; };
  const amounts = [0.01, 0.02, 0.05, 0.99, 1, 1.15, 10.01, 99.99, 100.005, 1150, 1149.99, 99999.99];
  for (let i = 0; i < 150; i++) amounts.push(Math.max(1, rnd() % 10000000) / 100);
  for (const rate of [15, 5, 0, 12.5]) {
    const ids = (await db.pool.query(
      `insert into invoices (client_id, contract_root_id, amount, vat_rate) select $1, $2, a, $3 from unnest($4::numeric[]) a returning amount, net_amount, vat_amount`,
      [clientId, root, rate, amounts.map((a) => Math.round(a * 100) / 100)])).rows;
    for (const r of ids) {
      const amount = num(r.amount), net = num(r.net_amount), vat = num(r.vat_amount);
      assert.equal(Math.round((net + vat) * 100), Math.round(amount * 100), `net+vat at ${amount}/${rate}`);
      assert.ok(vat >= 0 && net >= 0);
      assert.deepEqual(labels.splitGross(amount, rate), { net, vat }, `TS split differs at ${amount} @ ${rate}%`);
    }
  }
  // updating the amount re-splits; the check constraint holds
  const inv = await claim("contract", root, 115);
  await ledger.updateInvoice(inv, { amount: 230, dueDate: "2026-12-31" });
  const r = (await db.pool.query(`select net_amount, vat_amount from invoices where id = $1`, [inv])).rows[0];
  assert.deepEqual([num(r.net_amount), num(r.vat_amount)], [200, 30]);
  await db.pool.query(`delete from invoices where contract_root_id = $1`, [root]);
});

test("billable: SQL view and TS billableOf agree (subtotal × (1 + rate/100), halala rounding)", async () => {
  for (const [sub, rate] of [[1000, 15], [1000.05, 15], [333.33, 15], [0.01, 15], [12345.67, 5], [999.99, 0], [100, 12.5]] as const) {
    const root = await contract(sub, { vat: rate });
    assert.equal(num((await view("contract", root)).billable), labels.billableOf(sub, rate), `${sub} @ ${rate}%`);
  }
});

/* ---------- 3) status derived from receipts ---------- */

test("status: unpaid → partial → paid from receipts; over-collection shows as credit, never clipped", async () => {
  const root = await contract(1000);                       // billable 1150
  assert.equal((await view("contract", root)).payment, "unpaid");
  const inv = await claim("contract", root, 1150);
  assert.equal((await view("contract", root)).payment, "unpaid", "a claim alone does not pay anything");
  await receive(inv, 600);
  let b = await view("contract", root);
  assert.deepEqual([b.payment, num(b.settled), num(b.outstanding)], ["partial", 600, 550]);
  await receive(inv, 550);
  b = await view("contract", root);
  assert.deepEqual([b.payment, num(b.outstanding), num(b.credit)], ["paid", 0, 0]);
  const extra = await claim("contract", root, 100);
  await receive(extra, 100);
  b = await view("contract", root);
  assert.deepEqual([b.payment, num(b.settled), num(b.outstanding), num(b.credit)], ["paid", 1250, 0, 100]);
});

test("status: opening balance + receipts; vat_rate 0 bills the value; quotes bill their VAT-inclusive total", async () => {
  const root = await contract(2000);                       // billable 2300
  await db.pool.query(`insert into contract_tracking (root_id, opening_paid, opening_note) values ($1, 300, 'قبل النظام')`, [root]);
  const inv = await claim("contract", root, 1000);
  await receive(inv, 1000);
  const b = await view("contract", root);
  assert.deepEqual([b.payment, num(b.settled), num(b.outstanding)], ["partial", 1300, 1000]);
  const noVat = await contract(500, { vat: 0 });
  assert.equal(num((await view("contract", noVat)).billable), 500);
  const qid = await quote(1000);                           // total 1150
  const qi = await claim("quote", qid, 1150);
  await receive(qi, 1150);
  const qb = await view("quote", qid);
  assert.deepEqual([qb.payment, num(qb.billable), num(qb.outstanding)], ["paid", 1150, 0]);
});

test("getTracking / getQuoteTracking: payment status, covered instalments and balance are computed; writes ignore payment", async () => {
  const root = await contract(1000, { plan: 4 });          // 4 × 287.50
  const inv = await claim("contract", root, 600);
  await receive(inv, 600);
  const t = await tracking.getTracking(root);
  assert.equal(t.paymentStatus, "partial");
  assert.equal(t.installmentsPaid, 2, "600 of 1150 covers 2 of 4 instalments");
  assert.equal(t.balance?.outstanding, 550);
  await tracking.setTracking(root, { paymentNote: "ملاحظة", installmentsTotal: 2 });
  const t2 = await tracking.getTracking(root);
  assert.deepEqual([t2.paymentStatus, t2.installmentsTotal, t2.installmentsPaid, t2.paymentNote], ["partial", 2, 1, "ملاحظة"]);
  await assert.rejects(tracking.setTracking(root, { installmentsTotal: 1 }), /من 2 إلى/);
  const qid = await quote(100);
  assert.equal((await quoteTracking.getQuoteTracking(qid)).payment, "unpaid");
  await quoteTracking.setQuoteTracking(qid, { status: "sent", note: "n" });
  assert.equal((await quoteTracking.getQuoteTracking(qid)).payment, "unpaid");
});

test("claimOptions: remaining to claim = billable − opening − already claimed (gross), with net and VAT rate", async () => {
  const root = await contract(1000);
  await db.pool.query(`insert into contract_tracking (root_id, opening_paid) values ($1, 150)`, [root]);
  await claim("contract", root, 500);
  const o = await ledger.claimOptions({ contract: root });
  assert.deepEqual({ total: o.contract!.total, net: o.contract!.net, vatRate: o.contract!.vatRate, opening: o.contract!.opening, claimed: o.contract!.claimed, remaining: o.contract!.remaining },
    { total: 1150, net: 1000, vatRate: 15, opening: 150, claimed: 500, remaining: 500 });
});

/* ---------- 4) one source: dashboard == /finance == report ---------- */

test("invariant: dashboard outstanding == /finance contracts outstanding == contracts report == sum of contract_balances (non-cancelled)", async () => {
  const cancelled = await contract(5000, { state: "cancelled" });   // excluded everywhere
  const ci = await claim("contract", cancelled, 1000); await receive(ci, 100);
  const today = new Date().toISOString().slice(0, 10), year = Number(today.slice(0, 4));
  const [d, k, rep, sum] = await Promise.all([
    dashboard.getDashboard(year, today), finance.financeKpis(), reports.buildReport("contracts", {}),
    db.pool.query(`select coalesce(sum(outstanding), 0) s, coalesce(sum(billable), 0) b from contract_balances where state <> 'cancelled'`),
  ]);
  const expected = num(sum.rows[0].s);
  assert.ok(expected > 0, "test data has something outstanding");
  assert.equal(d.payments.outstanding, expected);
  assert.equal(k.contractsOutstanding, expected);
  assert.equal(rep.kind === "contracts" ? rep.summary.outstanding : NaN, expected);
  assert.equal(k.contracts, num(sum.rows[0].b), "finance contracts are on the same gross billable basis");
  const quotes = await db.pool.query(`select coalesce(sum(billable), 0) b, coalesce(sum(outstanding), 0) o from quote_balances where quote_status in ('approved', 'executed')`);
  assert.equal(k.quotes, num(quotes.rows[0].b));
  assert.equal(k.outstanding, Math.round((expected + num(quotes.rows[0].o)) * 100) / 100);
  assert.ok(k.credit >= 100, "over-collection from the status test is surfaced as credit");
});

/* ---------- 5) settle remainder ---------- */

test("settleRemaining: completes open claims, claims the unclaimed part, all in one transaction", async () => {
  const root = await contract(2000);                       // billable 2300
  await db.pool.query(`insert into contract_tracking (root_id, opening_paid) values ($1, 100)`, [root]);
  const inv = await claim("contract", root, 1000); await receive(inv, 400);
  const r = await bal.settleRemaining("contract", root, adminUser.id);
  assert.deepEqual(r, { amount: 1800, invoices: 2 });      // 600 on the open claim + new claim 1200 (2300 − 100 − 1000)
  const b = await view("contract", root);
  assert.deepEqual([b.payment, num(b.outstanding), num(b.credit), num(b.claimed)], ["paid", 0, 0, 2200]);
  await assert.rejects(bal.settleRemaining("contract", root, adminUser.id), { status: 409 });
  const c = await contract(100, { state: "cancelled" });
  await assert.rejects(bal.settleRemaining("contract", c, adminUser.id), { status: 409 });
  const qid = await quote(1000);
  assert.deepEqual(await bal.settleRemaining("quote", qid, adminUser.id), { amount: 1150, invoices: 1 });
  assert.equal((await view("quote", qid)).payment, "paid");
});

test("settleRemaining is atomic: two concurrent settles record the remainder exactly once", async () => {
  const root = await contract(1000);
  const results = await Promise.allSettled([bal.settleRemaining("contract", root, adminUser.id), bal.settleRemaining("contract", root, adminUser.id)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.filter((r) => r.status === "rejected" && (r.reason as { status?: number }).status === 409).length, 1);
  const b = await view("contract", root);
  assert.deepEqual([num(b.received), num(b.credit), b.payment], [1150, 0, "paid"]);
  // and a normal receipt racing a settle cannot over-collect either
  const root2 = await contract(1000);
  const inv = await claim("contract", root2, 1150);
  const race = await Promise.allSettled([bal.settleRemaining("contract", root2, adminUser.id), receive(inv, 1150)]);
  assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(num((await view("contract", root2)).received), 1150);
});

/* ---------- 6) opening_paid: permission, reason, password, audit ---------- */

test("setOpeningPaid: permission key, reason and password are all required; audited with old/new/reason", async () => {
  const root = await contract(1000);
  const input = (o: Partial<{ amount: number; reason: string; password: string }> = {}) =>
    ({ kind: "contract" as const, rootId: root, amount: 1150, reason: "سُدِّد نقداً قبل النظام", password: PW, ...o });
  const ctx = { ip: "192.168.3.9" };
  await assert.rejects(bal.setOpeningPaid(plainUser, input(), ctx), { status: 403 });
  await assert.rejects(bal.setOpeningPaid(openingUser, input({ reason: "   " }), ctx), { status: 400 });
  await assert.rejects(bal.setOpeningPaid(openingUser, input({ amount: 1150.01 }), ctx), { status: 400 });
  await assert.rejects(bal.setOpeningPaid(openingUser, input({ amount: -1 }), ctx), { status: 400 });
  await assert.rejects(bal.setOpeningPaid(openingUser, input({ password: "wrong-password" }), ctx), { status: 401 });
  await assert.rejects(bal.setOpeningPaid(openingUser, input({ password: "" }), ctx), { status: 400 });
  assert.equal(num((await view("contract", root)).opening_paid), 0, "nothing changed by the rejected attempts");

  assert.deepEqual(await bal.setOpeningPaid(openingUser, input(), ctx), { before: 0, after: 1150 });
  const b = await view("contract", root);
  assert.deepEqual([num(b.opening_paid), b.opening_note, b.payment], [1150, "سُدِّد نقداً قبل النظام", "paid"]);
  const log = (await db.pool.query(`select username, detail from audit_log where action = 'payments.opening' order by id desc limit 1`)).rows[0];
  assert.equal(log.username, "accountant");
  assert.match(log.detail, /^old=0\.00 new=1150\.00 reason=سُدِّد نقداً قبل النظام$/);
  const failed = (await db.pool.query(`select count(*)::int n from audit_log where action = 'confirm.failed' and target = 'payments.opening'`)).rows[0].n;
  assert.equal(failed, 1, "the wrong password was audited");
  // the built-in admin role has the key (seeded by 058) and passes too
  assert.ok((await db.pool.query(`select 'payments.opening' = any(permissions) ok from roles where is_admin`)).rows[0].ok);
  assert.deepEqual(await bal.setOpeningPaid(adminUser, { ...input({ amount: 500, reason: "تصحيح" }), password: PW }, ctx), { before: 1150, after: 500 });
  // quotes too
  const qid = await quote(100);
  await bal.setOpeningPaid(openingUser, { kind: "quote", rootId: qid, amount: 115, reason: "سُدِّد قبل النظام", password: PW }, ctx);
  assert.equal((await view("quote", qid)).payment, "paid");
});

/* ---------- 7) notifications follow the ledger ---------- */

test("notifications: unpaid and partial-without-plan contracts alert with the outstanding amount; planned partial and paid do not", async () => {
  const unpaid = await contract(1000);
  const partial = await contract(1000); const pi = await claim("contract", partial, 500); await receive(pi, 500);
  const planned = await contract(1000, { plan: 4 }); const pl = await claim("contract", planned, 500); await receive(pl, 500);
  const paid = await contract(1000); await bal.settleRemaining("contract", paid, adminUser.id);
  const n = await notices.getNotices(adminUser, new Date().toISOString().slice(0, 10));
  const all = [...n.active, ...n.scheduled].filter((x) => x.kind === "unpaid");
  const amountOf = (root: string) => all.find((x) => x.rootId === root)?.amount;
  assert.equal(amountOf(unpaid), 1150);
  assert.equal(amountOf(partial), 650);
  assert.equal(amountOf(planned), undefined);
  assert.equal(amountOf(paid), undefined);
});

/* ---------- 8) CSV import: blank = unpaid, explicit values → opening balance ---------- */

test("contract import: blank payment = 0, «تم السداد» = billable, amounts and percentages; installments word and over-billable rejected", async () => {
  const head = "اسم العميل,رقم العقد,القيمة,تاريخ البداية,تاريخ النهاية,المسدَّد";
  const bad = importFormat.readImportFile([head, "ع,24-0901,1000,2024-01-01,2024-12-31,دفعات", "ع,24-0902,1000,2024-01-01,2024-12-31,99999", "ع,24-0903,1000,2024-01-01,2024-12-31,150%"].join("\n"));
  assert.equal(bad.rows.length, 0);
  assert.equal(bad.errors.length, 3);
  assert.match(bad.errors.map((e) => e.message).join(" | "), /بدل «دفعات».*أكبر من قيمة العقد شاملة الضريبة.*من 0% إلى 100%/);

  const csv = [head,
    "عميل الاستيراد,24-0911,1000,2024-01-01,2024-12-31,",
    "عميل الاستيراد,24-0912,1000,2024-01-01,2024-12-31,تم السداد",
    "عميل الاستيراد,24-0913,10000,2024-01-01,2024-12-31,5000",
    "عميل الاستيراد,24-0914,2000,2024-01-01,2024-12-31,50%",
    "عميل الاستيراد,24-0915,1000,2024-01-01,2024-12-31,لم يتم السداد"].join("\n");
  const r = await importer.commitImport(csv, true, adminUser.id);
  assert.equal(r.imported, 5, JSON.stringify(r.errors));
  const rows = (await db.pool.query(`select serial_number, opening_paid, payment from contract_balances where serial_number like '24-091%' order by 1`)).rows;
  assert.deepEqual(rows.map((x) => [x.serial_number, num(x.opening_paid), x.payment]), [
    ["24-0911", 0, "unpaid"], ["24-0912", 1150, "paid"], ["24-0913", 5000, "partial"], ["24-0914", 1150, "partial"], ["24-0915", 0, "unpaid"],
  ]);
  assert.equal(importer.importedPaid({ kind: "amount", value: 2000 }, 1150), 1150, "capped at billable when the company VAT rate is lower than the pre-check");
});
