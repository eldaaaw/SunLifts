import { before, beforeEach, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  skipFriday,
  quoteColor,
  dateSchema,
  type VisitDetail,
} from "../lib/visit-types";
import type { DocumentInput } from "../lib/schemas";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.VISITS_TEST_DATABASE_URL;
if (
  !url ||
  !/^elevator_visits_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1))
)
  throw new Error(
    "Set VISITS_TEST_DATABASE_URL to a dedicated elevator_visits_test_* database; its schema will be reset.",
  );
process.env.DATABASE_URL = url;
let visits: typeof import("../lib/visits");
let documents: typeof import("../lib/documents");
let quotes: typeof import("../lib/quote-tracking");
let tracking: typeof import("../lib/tracking");
let db: typeof import("../lib/db");
const setup = new Pool({ connectionString: url });
let clientId: string, userId: string;
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Riyadh",
}).format(new Date());
before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  // fresh installs start with a blank company row (migration 061); confirming documents needs a complete identity
  await setup.query(`update company_settings set company_name = 'منشأة اختبار', tax_legal_name = 'منشأة اختبار', vat_number = '300000000000003', cr_number = '1010000000' where id = 1`);
  // Applying an upgrade twice must preserve constraints and stored results.
  await setup.query(
    readFileSync("db/migrations/012_monthly_visits.sql", "utf8"),
  );
  await setup.query(
    readFileSync("db/migrations/022_transaction_only_contracts.sql", "utf8"),
  );
  await setup.query(readFileSync("db/migrations/041_contract_visit_day.sql", "utf8"));
  visits = await import("../lib/visits");
  documents = await import("../lib/documents");
  quotes = await import("../lib/quote-tracking");
  tracking = await import("../lib/tracking");
  db = await import("../lib/db");
  clientId = (
    await db.pool.query(
      "insert into clients(name) values('عميل اختبار') returning id",
    )
  ).rows[0].id;
  const role = (
    await db.pool.query(
      "insert into roles(name,permissions) values('visit-test','{}') returning id",
    )
  ).rows[0].id;
  userId = (
    await db.pool.query(
      "insert into users(username,display_name,password_hash,role_id) values('visit-test','فني اختبار','unused',$1) returning id",
      [role],
    )
  ).rows[0].id;
});
beforeEach(async () => {
  await db.pool.query("truncate documents cascade");
  await db.pool.query(
    "update app_settings set value='\"2024-01-01\"' where key='monthly_visits_start'",
  );
});
after(async () => {
  await setup.end();
  await db?.pool.end();
});

async function contract(
  start: string,
  end: string,
  options: { state?: string; draft?: boolean; count?: number; imported?: boolean; serial?: string } = {},
) {
  const id = randomUUID();
  await db.pool.query(
    `insert into documents(id,root_id,doc_type,status,serial_number,client_id,title,project_location,issue_date,meta)
    values($1,$1,'contract',$2,$3,$4,'عقد اختبار','موقع اختبار',$5,$6::jsonb)`,
    [
      id,
      options.draft ? "draft" : "confirmed",
      options.draft ? null : (options.serial ?? `TEST-${id}`),
      clientId,
      start,
      JSON.stringify({
        startDate: start,
        endDate: end,
        elevatorsCount: options.count ?? 2,
        attachments: { floors: "7", buildingName: "موقع اختبار" },
        ...(options.imported ? { imported: true } : {}),
      }),
    ],
  );
  await db.pool.query(
    "insert into contract_tracking(root_id,state) values($1,$2)",
    [id, options.state ?? "active"],
  );
  return id;
}
async function dueVisit(): Promise<VisitDetail> {
  const date = new Date(today + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() - 1);
  const start = date.toISOString().slice(0, 10);
  await db.pool.query(
    "update app_settings set value=to_jsonb($1::text) where key='monthly_visits_start'",
    [start.slice(0, 7) + "-01"],
  );
  const root = await contract(start, "2099-12-31");
  await visits.generateVisits();
  const id = (
    await db.pool.query(
      "select id from monthly_visits where contract_root_id=$1 order by scheduled_date limit 1",
      [root],
    )
  ).rows[0].id;
  return visits.getVisit(id);
}
function checked(d: VisitDetail) {
  return d.visit.checklist.map((e) => ({
    ...e,
    checks: e.checks.map((c) => ({ ...c, state: "ok" as const })),
  }));
}

test("month-end clamp, leap year, Friday rollover and concurrent idempotency", async () => {
  const root = await contract("2024-01-31", "2025-12-31");
  await Promise.all([
    db.pool.query("select generate_monthly_visits('2024-05-01')"),
    db.pool.query("select generate_monthly_visits('2024-05-01')"),
  ]);
  const rows = (
    await db.pool.query(
      "select service_month,original_date,scheduled_date from monthly_visits where contract_root_id=$1 order by service_month",
      [root],
    )
  ).rows;
  assert.equal(rows.length, 6);
  assert.equal(rows[1].scheduled_date, "2024-02-29");
  assert.equal(rows[3].scheduled_date, "2024-04-30");
  assert.equal(rows[4].original_date, "2024-05-31");
  assert.equal(rows[4].scheduled_date, "2024-06-01");
  assert.equal(rows[5].original_date, "2024-06-30");
  assert.equal(
    (await db.pool.query("select count(*)::int as n from visit_history"))
      .rows[0].n,
    6,
  );
});
test("inactive, draft and expired contracts are excluded; Friday at expiry can be serviced Saturday", async () => {
  await contract("2024-01-01", "2025-01-01", { state: "cancelled" });
  await contract("2024-01-01", "2025-01-01", { state: "pending" });
  await contract("2024-01-01", "2025-01-01", { draft: true });
  await contract("2023-01-01", "2023-12-31");
  const last = await contract("2024-05-31", "2024-05-31");
  await db.pool.query("select generate_monthly_visits('2024-06-01')");
  const rows = (
    await db.pool.query(
      "select contract_root_id,scheduled_date from monthly_visits",
    )
  ).rows;
  assert.deepEqual(rows, [
    { contract_root_id: last, scheduled_date: "2024-06-01" },
  ]);
});
test("transaction-only contracts get no visits; existing scheduled ones are hidden until re-enabled", async () => {
  const root = await contract("2024-01-01", "2099-12-31");
  await db.pool.query("select generate_monthly_visits()");
  const scheduled = (
    await db.pool.query(
      "select count(*)::int as n from monthly_visits where contract_root_id=$1 and status='scheduled'",
      [root],
    )
  ).rows[0].n;
  assert.ok(scheduled > 0);

  await tracking.setTracking(root, { periodicVisits: false });
  const before = (
    await db.pool.query("select count(*)::int as n from monthly_visits")
  ).rows[0].n;
  await db.pool.query("select generate_monthly_visits()");
  assert.equal(
    (await db.pool.query("select count(*)::int as n from monthly_visits"))
      .rows[0].n,
    before,
  );
  assert.equal(
    (
      await db.pool.query(
        "select next_visit_date from contract_tracking where root_id=$1",
        [root],
      )
    ).rows[0].next_visit_date,
    null,
  );
  assert.equal((await visits.contractVisits(root)).visits.length, 0);
  const id = (
    await db.pool.query(
      "select id,version from monthly_visits where contract_root_id=$1 order by scheduled_date limit 1",
      [root],
    )
  ).rows[0];
  await assert.rejects(
    visits.updateVisit(
      id.id,
      { action: "reschedule", version: id.version, date: "2099-01-04" },
      userId,
    ),
    /معاملة فقط/,
  );

  await tracking.setTracking(root, { periodicVisits: true });
  assert.equal((await visits.contractVisits(root)).visits.length, scheduled);
  assert.notEqual(
    (
      await db.pool.query(
        "select next_visit_date from contract_tracking where root_id=$1",
        [root],
      )
    ).rows[0].next_visit_date,
    null,
  );
});
test("editing an existing contract loads and saves its periodic-visits flag", async () => {
  const root = await contract("2024-01-01", "2099-12-31");
  await db.pool.query("select generate_monthly_visits()");
  // كصفحة التعديل: مراجعة قابلة للتعديل من العقد المعتمد، ثم قيمها الحالية في النموذج
  const draftId = await documents.createRevision(root);
  const loaded = await documents.loadDocument(draftId);
  assert.equal(loaded?.tracking?.periodicVisits, true);
  const { settings, status, serialNumber, revision, ...initial } = loaded!;
  void settings; void status; void serialNumber; void revision;
  await documents.saveDraft(
    { ...initial, tracking: { ...initial.tracking, periodicVisits: false } },
    userId,
  );
  assert.equal((await documents.loadDocument(draftId))?.tracking?.periodicVisits, false);
  assert.equal((await documents.loadDocument(root))?.tracking?.periodicVisits, false);
  assert.equal((await visits.contractVisits(root)).visits.length, 0);
});
test("commission: fixed amount replaces the percentage and survives the edit form round-trip", async () => {
  const agents = await import("../lib/agents");
  // مسودة: العقد المعتمد مقفل، والعمولة «المتوقعة» تُحسب بالقاعدة نفسها
  const root = await contract("2024-01-01", "2099-12-31", { draft: true });
  await db.pool.query("update documents set subtotal=20000 where id=$1", [root]);
  const agent = (await db.pool.query("insert into agents(name) values('مندوب اختبار') returning id")).rows[0].id;
  await agents.setCommission(root, agent, { percent: 10 });
  assert.equal((await agents.getCommission(root))?.line.amount, 2000);
  await agents.setCommission(root, agent, { fixedAmount: 1234.5 });
  const line = (await agents.getCommission(root))!.line;
  assert.deepEqual([line.amount, line.fixedAmount, line.percent], [1234.5, 1234.5, null]);
  assert.deepEqual((await documents.loadDocument(root))?.commission, { agentId: agent, fixedAmount: 1234.5 });
  await assert.rejects(
    db.pool.query("update commissions set percent=5 where root_id=$1", [root]),
    /commissions_one_basis/,
  );
  await assert.rejects(agents.setCommission(root, agent, {}), /نسبة العمولة/);
  await agents.setCommission(root, agent, { percent: 5 });
  assert.equal((await agents.getCommission(root))?.line.amount, 1000);
  await agents.setCommission(root, "", {});
  assert.equal(await agents.getCommission(root), null);
});
test("rollout does not invent old history; missed months catch up without duplication", async () => {
  await db.pool.query(
    "update app_settings set value='\"2024-04-01\"' where key='monthly_visits_start'",
  );
  await contract("2023-01-15", "2025-12-31");
  await db.pool.query("select generate_monthly_visits('2024-06-01')");
  assert.deepEqual(
    (
      await db.pool.query(
        "select service_month from monthly_visits order by service_month",
      )
    ).rows.map((r) => r.service_month),
    ["2024-04-01", "2024-05-01", "2024-06-01", "2024-07-01"],
  );
});
test("reschedule skips Friday, persists history and rejects stale versions and out-of-contract dates", async () => {
  const d = await dueVisit();
  const friday = new Date(today + "T12:00:00Z");
  while (friday.getUTCDay() !== 5) friday.setUTCDate(friday.getUTCDate() + 1);
  const date = friday.toISOString().slice(0, 10);
  const updated = await visits.updateVisit(
    d.visit.id,
    { action: "reschedule", version: d.visit.version, date },
    userId,
  );
  assert.equal(updated.visit.date, skipFriday(date));
  assert.equal(updated.history[0].actor, "فني اختبار");
  assert.equal(updated.history[0].action, "rescheduled");
  assert.equal(
    (
      await db.pool.query(
        "select next_visit_date from contract_tracking where root_id=$1",
        [d.visit.rootId],
      )
    ).rows[0].next_visit_date,
    updated.visit.date,
  );
  await assert.rejects(
    visits.updateVisit(
      d.visit.id,
      { action: "reschedule", version: d.visit.version, date },
      userId,
    ),
    /مستخدم آخر/,
  );
  await assert.rejects(
    visits.updateVisit(
      d.visit.id,
      {
        action: "reschedule",
        version: updated.visit.version,
        date: "2000-01-01",
      },
      userId,
    ),
    /فترة العقد/,
  );
});
test("not completed requires reason; completion requires full checklist and preserves immutable results", async () => {
  let d = await dueVisit();
  await assert.rejects(
    visits.updateVisit(
      d.visit.id,
      {
        action: "finish",
        version: d.visit.version,
        status: "not_completed",
        checklist: d.visit.checklist,
        reason: "   ",
      },
      userId,
    ),
    /مطلوب/,
  );
  await assert.rejects(
    visits.updateVisit(
      d.visit.id,
      {
        action: "finish",
        version: d.visit.version,
        status: "completed_clear",
        checklist: d.visit.checklist,
      },
      userId,
    ),
    /جميع المصاعد/,
  );
  d = await visits.updateVisit(
    d.visit.id,
    {
      action: "finish",
      version: d.visit.version,
      status: "not_completed",
      checklist: d.visit.checklist,
      reason: "الموقع مغلق",
    },
    userId,
  );
  assert.equal(d.visit.reason, "الموقع مغلق");
  assert.equal(d.visit.completedAt, null);
  d = await visits.updateVisit(
    d.visit.id,
    {
      action: "finish",
      version: d.visit.version,
      status: "completed_clear",
      checklist: checked(d),
    },
    userId,
  );
  assert.ok(d.visit.completedAt);
  assert.equal(d.visit.reason, "");
  await assert.rejects(
    visits.updateVisit(
      d.visit.id,
      { action: "reschedule", version: d.visit.version, date: today },
      userId,
    ),
    /مكتملة/,
  );
  assert.equal((await visits.visitStats()).completed, 1);
  assert.equal((await visits.quickVisits("completed"))[0].id, d.visit.id);
});
test("templates are scoped by contract and elevator; prior results remain unchanged", async () => {
  let d = await dueVisit();
  const checks = checked(d);
  checks[0].checks[0].label = "فحص مخصص للمصعد الأول";
  d = await visits.updateVisit(
    d.visit.id,
    {
      action: "save",
      version: d.visit.version,
      checklist: checks,
      saveTemplate: true,
      notes: "ملاحظات محفوظة",
    },
    userId,
  );
  assert.equal(d.visit.notes, "ملاحظات محفوظة");
  const next = (
    await db.pool.query(
      "select id from monthly_visits where contract_root_id=$1 and id<>$2 order by scheduled_date limit 1",
      [d.visit.rootId, d.visit.id],
    )
  ).rows[0].id;
  const nextDetail = await visits.getVisit(next);
  assert.equal(
    nextDetail.visit.checklist[0].checks[0].label,
    "فحص مخصص للمصعد الأول",
  );
  assert.equal(nextDetail.visit.checklist[0].checks[0].state, "pending");
  assert.notEqual(
    nextDetail.visit.checklist[1].checks[0].label,
    "فحص مخصص للمصعد الأول",
  );
  assert.equal(
    (await visits.getVisit(d.visit.id)).visit.checklist[0].checks[0].state,
    "ok",
  );
  const other = await dueVisit();
  assert.notEqual(
    other.visit.checklist[0].checks[0].label,
    "فحص مخصص للمصعد الأول",
  );
  await assert.rejects(
    visits.updateVisit(
      d.visit.id,
      {
        action: "save",
        version: d.visit.version,
        checklist: checks.slice(0, 1),
      },
      userId,
    ),
    /كل مصعد/,
  );
});
test("notes create quote request; concurrent save links one quote atomically; green requires approval AND execution", async () => {
  let d = await dueVisit();
  await assert.rejects(
    visits.updateVisit(
      d.visit.id,
      {
        action: "finish",
        version: d.visit.version,
        status: "completed_notes",
        checklist: checked(d),
      },
      userId,
    ),
    /دوّن/,
  );
  d = await visits.updateVisit(
    d.visit.id,
    {
      action: "finish",
      version: d.visit.version,
      status: "completed_notes",
      checklist: checked(d),
      notes: "يحتاج تغيير الإنارة",
    },
    userId,
  );
  assert.equal((await visits.pendingVisitQuotes()).length, 1);
  assert.equal(quoteColor(d.visit), "yellow");
  const input: DocumentInput = {
    docType: "quote",
    title: "عرض من زيارة",
    client: { id: clientId, name: "عميل اختبار" },
    issueDate: today,
    vatRate: 15,
    meta: {},
    projectLocation: d.visit.siteName,
    items: [{ description: "إنارة", quantity: 1, unit: "عدد", unitPrice: 100 }],
    clauses: [],
    fromVisit: d.visit.id,
  };
  const saved = await Promise.allSettled([
    documents.saveDraft(input, userId),
    documents.saveDraft(input, userId),
  ]);
  assert.equal(saved.filter((r) => r.status === "fulfilled").length, 1);
  d = await visits.getVisit(d.visit.id);
  assert.ok(d.visit.quoteId);
  assert.equal((await visits.pendingVisitQuotes()).length, 0);
  const quoteId = d.visit.quoteId!;
  assert.equal(
    (await quotes.getQuoteTracking(quoteId)).contractRootId,
    d.visit.rootId,
  );
  await assert.rejects(
    quotes.setQuoteTracking(quoteId, { status: "executed" }),
    /معتمداً/,
  );
  await documents.confirmDocument(quoteId);
  await quotes.setQuoteTracking(quoteId, { status: "sent" });
  assert.equal(quoteColor((await visits.getVisit(d.visit.id)).visit), "blue");
  await quotes.setQuoteTracking(quoteId, { status: "approved" });
  assert.equal(quoteColor((await visits.getVisit(d.visit.id)).visit), "blue");
  await quotes.setQuoteTracking(quoteId, { status: "executed" });
  assert.equal(quoteColor((await visits.getVisit(d.visit.id)).visit), "green");
  await assert.rejects(
    quotes.setQuoteTracking(quoteId, { contractRootId: "" }),
    /لا يمكن/,
  );
  await quotes.setQuoteTracking(quoteId, { status: "prepared" });
  assert.equal((await quotes.getQuoteTracking(quoteId)).executedAt, null);
});
test("date validation rejects impossible dates and Friday rolls across month and year", () => {
  assert.equal(dateSchema.safeParse("2025-02-29").success, false);
  assert.equal(dateSchema.safeParse("2024-02-29").success, true);
  assert.equal(skipFriday("2021-12-31"), "2022-01-01");
  assert.equal(skipFriday("2024-05-31"), "2024-06-01");
});

test("fixed visit day: Friday moves back to Thursday, day 1 forward to Saturday, never past contract end", async () => {
  const d8 = await contract("2026-12-01", "2027-02-05");
  const d1 = await contract("2026-12-01", "2027-02-05");
  await db.pool.query("update contract_tracking set visit_day=case root_id when $1::uuid then 8 else 1 end where root_id in ($1,$2)", [d8, d1]);
  await db.pool.query("update app_settings set value='\"2026-12-01\"' where key='monthly_visits_start'");
  await db.pool.query("select generate_monthly_visits('2027-01-15')");
  const rows = (await db.pool.query(
    "select contract_root_id as root,original_date,scheduled_date from monthly_visits order by contract_root_id=$1 desc,service_month", [d8])).rows;
  assert.deepEqual(rows, [
    { root: d8, original_date: "2026-12-08", scheduled_date: "2026-12-08" },
    { root: d8, original_date: "2027-01-08", scheduled_date: "2027-01-07" },   // الجمعة → الخميس
    { root: d1, original_date: "2026-12-01", scheduled_date: "2026-12-01" },
    { root: d1, original_date: "2027-01-01", scheduled_date: "2027-01-02" },   // اليوم الأول الجمعة → السبت
    { root: d1, original_date: "2027-02-01", scheduled_date: "2027-02-01" },   // فبراير: اليوم 8 بعد نهاية العقد فلا زيارة له
  ]);
  const { visitDate } = await import("../lib/visit-redistribution");
  assert.equal(visitDate("2027-01-01", 8), "2027-01-07");
  assert.equal(visitDate("2027-01-01", 1), "2027-01-02");
  assert.equal(visitDate("2027-01-01", 28), "2027-01-28");
});

test("redistributing imported visits: even fixed days, future scheduled visits only, idempotent, others untouched", async () => {
  const shift = (d: string, days: number) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + days); return x.toISOString().slice(0, 10); };
  const start = shift(today, -45);
  await db.pool.query("update app_settings set value=to_jsonb($1::text) where key='monthly_visits_start'", [start.slice(0, 7) + "-01"]);
  const N = 28;
  const imported: string[] = [];
  for (let i = 0; i < N; i++) imported.push(await contract(start, shift(start, 364), { imported: true, serial: `IMP-${String(i).padStart(3, "0")}` }));
  const manual = await contract(start, shift(start, 364));
  const cancelled = await contract(start, shift(start, 364), { imported: true, state: "cancelled", serial: "IMP-999" });
  await visits.generateVisits();
  const snapshot = async () => (await db.pool.query(
    "select id,contract_root_id as root,service_month,original_date,scheduled_date,status,version from monthly_visits order by id")).rows;
  const before = await snapshot();
  await db.pool.query("update monthly_visits set status='completed_clear', completed_at=now() where contract_root_id=$1 and scheduled_date>=$2", [imported[0], today]);
  const done = (await db.pool.query("select id,scheduled_date from monthly_visits where contract_root_id=$1 and status<>'scheduled'", [imported[0]])).rows;

  const r = await import("../lib/visit-redistribution");
  const pre = await r.previewRedistribution();
  assert.equal(pre.contracts, N);
  const res = await r.applyRedistribution(userId);
  assert.equal(res.contracts, N);
  assert.equal(res.visits, pre.visits);
  // 28 عقداً على 28 يوماً: كل يوم مرة، بترتيب أرقام العقود
  const days = (await db.pool.query("select root_id,visit_day from contract_tracking where root_id = any($1::uuid[])", [imported])).rows;
  assert.deepEqual(imported.map((id) => days.find((d) => d.root_id === id)!.visit_day), Array.from({ length: N }, (_, i) => i + 1));
  assert.equal((await db.pool.query("select visit_day from contract_tracking where root_id=$1", [manual])).rows[0].visit_day, null);
  assert.equal((await db.pool.query("select visit_day from contract_tracking where root_id=$1", [cancelled])).rows[0].visit_day, null);

  const after = await snapshot();
  let moved = 0;
  for (const b of before) {
    const a = after.find((x) => x.id === b.id)!;
    const i = imported.indexOf(b.root);
    const isDone = done.some((d) => d.id === b.id);
    if (i < 0 || b.scheduled_date < today || isDone) {   // عقد غير مستورد أو ملغى، أو زيارة ماضية أو منفّذة: لا تتغير
      assert.equal(a.scheduled_date, b.scheduled_date); assert.equal(a.original_date, b.original_date); continue;
    }
    if (a.version === b.version) continue;   // تاريخها الجديد قبل اليوم أو خارج العقد، أو لم يتغير
    moved++;
    assert.equal(Number(a.original_date.slice(8)), i + 1);
    assert.equal(a.original_date.slice(0, 7), b.service_month.slice(0, 7));
    assert.notEqual(new Date(a.scheduled_date + "T12:00:00Z").getUTCDay(), 5);
    assert.ok(a.scheduled_date >= today);
  }
  assert.equal(moved, res.visits);
  assert.ok(moved > 0);
  const hist = (await db.pool.query("select count(*)::int n, bool_and(actor_id=$1) mine from visit_history where action='rescheduled'", [userId])).rows[0];
  assert.equal(hist.n, moved); assert.equal(hist.mine, true);
  // next_visit_date يتبع الجدول الجديد
  const nv = (await db.pool.query("select next_visit_date from contract_tracking where root_id=$1", [imported[27]])).rows[0].next_visit_date;
  assert.equal(nv, (await db.pool.query("select min(scheduled_date)::text d from monthly_visits where contract_root_id=$1 and status='scheduled' and scheduled_date>=$2", [imported[27], today])).rows[0].d);

  // إعادة التشغيل لا تغيّر شيئاً
  assert.deepEqual(await r.applyRedistribution(userId), { contracts: 0, visits: 0, days: [] });
  assert.deepEqual(await snapshot(), after);

  // الأشهر القادمة تُولَّد على اليوم الثابت
  await db.pool.query("select generate_monthly_visits($1::date)", [shift(today, 62)]);
  const later = (await db.pool.query(
    "select contract_root_id as root,original_date from monthly_visits where service_month > $1::date and contract_root_id = any($2::uuid[])",
    [shift(today, 31).slice(0, 7) + "-01", imported])).rows;
  assert.ok(later.length > 0);
  for (const v of later) assert.equal(Number(v.original_date.slice(8)), imported.indexOf(v.root) + 1);
});
