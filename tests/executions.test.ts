import { before, beforeEach, after, test, inDefaultTenant, runtimeUrl, useDefaultTenant } from "./helpers/tenant";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.EXECUTIONS_TEST_DATABASE_URL;
if (!url || !/^elevator_executions_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set EXECUTIONS_TEST_DATABASE_URL to a dedicated elevator_executions_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production
let ex: typeof import("../lib/executions");
let db: typeof import("../lib/db");
const setup = new Pool({ connectionString: url });
let clientId: string, userId: string;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  await useDefaultTenant(setup);
  await inDefaultTenant(async () => {
  ex = await import("../lib/executions");
  db = await import("../lib/db");
  clientId = (await db.db.query("insert into clients(name) values('عميل تنفيذ') returning id")).rows[0].id;
  const role = (await db.db.query("insert into roles(name,permissions) values('ex-test','{}') returning id")).rows[0].id;
  userId = (await db.db.query("insert into users(username,display_name,password_hash,role_id) values('ex-test','مشرف اختبار','x',$1) returning id", [role])).rows[0].id;
  });
});
beforeEach(async () => { await setup.query("truncate documents cascade"); });   // cleanup is an admin action (elevator_app cannot truncate)
after(async () => { await setup.end(); await db?.endPool(); });

type Line = [section: string | null, description: string, unit?: string, quantity?: number];
/** مراجعة عرض سعر: مسودة بأصنافها ثم تُعتمد (والسابقة تصير superseded) */
async function revision(root: string | null, rev: number, lines: Line[]) {
  const id = randomUUID(), r = root ?? id;
  await db.db.query(
    `insert into documents(id,root_id,doc_type,status,client_id,title,project_location,issue_date,meta,revision) values($1,$2,'quote','draft',$3,'تركيب مصعد','مكة',current_date,'{}',$4)`,
    [id, r, clientId, rev]);
  for (const [i, [section, description, unit = "حبة", quantity = 1]] of lines.entries())
    await db.db.query(`insert into document_items(document_id,position,description,unit,quantity,unit_price,section) values($1,$2,$3,$4,$5,10,$6)`, [id, i + 1, description, unit, quantity, section]);
  if (root) await db.db.query(`update documents set status='superseded', superseded_at=now() where root_id=$1 and status='confirmed'`, [root]);
  await db.db.query(`update documents set status='confirmed', confirmed_at=now(), serial_number=$2 where id=$1`, [id, `QUO-T-${r.slice(0, 4)}-R${rev}`]);
  return { id, root: r };
}
async function quote(lines: Line[], status = "approved") {
  const q = await revision(null, 1, lines);
  await db.db.query(`insert into quote_tracking(root_id,status) values($1,$2)`, [q.root, status]);
  return q;
}
const full = async (id: string) => {
  const e = await ex.getExecution(id, userId);
  assert.ok(e && !("notApproved" in e));
  return e;
};

test("tasks are created from the approved revision with stages; status raises completion; failed keeps it", async () => {
  const q = await quote([["الأبواب", "باب"], ["الأبواب", "سكة", "متر", 14], ["الماكينة", "ماكينة"]]);
  const e = await full(q.id);
  assert.deepEqual(e.tasks.map((t) => [t.section, t.description, t.unit, t.quantity, t.status, t.completion]),
    [["الأبواب", "باب", "حبة", 1, "pending", 0], ["الأبواب", "سكة", "متر", 14, "pending", 0], ["الماكينة", "ماكينة", "حبة", 1, "pending", 0]]);
  const [door, rail, machine] = e.tasks;
  assert.equal((await ex.updateTask(e.rootId, door.id, { status: "supplied" }, userId)).completion, 40);
  assert.equal((await ex.updateTask(e.rootId, door.id, { completion: 55 }, userId)).completion, 55);
  assert.equal((await ex.updateTask(e.rootId, door.id, { status: "ordered" }, userId)).completion, 55, "a lower status does not lower completion");
  assert.equal((await ex.updateTask(e.rootId, rail.id, { status: "operational" }, userId)).completion, 100);
  await ex.updateTask(e.rootId, machine.id, { completion: 30 }, userId);
  const failed = await ex.updateTask(e.rootId, machine.id, { status: "failed", notes: "عطل في المحرك" }, userId);
  assert.deepEqual([failed.status, failed.completion, failed.notes, failed.updatedBy], ["failed", 30, "عطل في المحرك", "مشرف اختبار"]);
  // فتح الصفحة مرة أخرى بلا مراجعة جديدة: لا تكرار ولا تغيير
  const again = await full(q.root);
  assert.equal(again.tasks.length, 3);
  assert.deepEqual(again.tasks.map((t) => t.completion), [55, 100, 30]);
});

test("a new confirmed revision keeps matched progress, adds new lines, and keeps removed ones as read-only orphans", async () => {
  const q = await quote([["الأبواب", "باب"], ["الأبواب", "سكة"], ["الماكينة", "ماكينة"]]);
  const e = await full(q.id);
  await ex.updateTask(e.rootId, e.tasks[0].id, { status: "installed", notes: "تم تركيب الدور الأول" }, userId);
  await ex.updateTask(e.rootId, e.tasks[1].id, { status: "operational" }, userId);
  // R2: «سكة» حُذفت، «ماكينة» صارت كميتها 2، وأُضيف «كنترول»
  await revision(q.root, 2, [["الأبواب", "باب"], ["الماكينة", "ماكينة", "حبة", 2], ["الكهرباء", "كنترول"]]);
  const e2 = await full(q.root);
  const live = e2.tasks.filter((t) => !t.orphaned), orphan = e2.tasks.filter((t) => t.orphaned);
  assert.deepEqual(live.map((t) => [t.description, t.status, t.completion, t.quantity, t.notes]),
    [["باب", "installed", 70, 1, "تم تركيب الدور الأول"], ["ماكينة", "pending", 0, 2, ""], ["كنترول", "pending", 0, 1, ""]]);
  assert.deepEqual(orphan.map((t) => [t.description, t.status, t.completion]), [["سكة", "operational", 100]]);
  assert.equal(e2.revised, true);
  await assert.rejects(ex.updateTask(e2.rootId, orphan[0].id, { status: "failed" }, userId), /لم يعد في عرض السعر/);
  // R3 تعيد «سكة»: يعود البند نفسه بحالته
  await revision(q.root, 3, [["الأبواب", "باب"], ["الأبواب", "سكة"], ["الماكينة", "ماكينة", "حبة", 2], ["الكهرباء", "كنترول"]]);
  const e3 = await full(q.root);
  assert.equal(e3.tasks.filter((t) => t.orphaned).length, 0);
  assert.deepEqual(e3.tasks.find((t) => t.description === "سكة")!.status, "operational");
  assert.equal(e3.tasks.length, 4);
});

test("only approved/executed quotes start execution; concurrent opens create tasks once", async () => {
  const sent = await quote([[null, "صنف"]], "sent");
  const r = await ex.getExecution(sent.id, userId);
  assert.ok(r && "notApproved" in r);
  assert.equal((await db.db.query("select count(*)::int n from executions")).rows[0].n, 0);
  const q = await quote([[null, "أ"], [null, "ب"]], "executed");
  await Promise.all([ex.getExecution(q.id, userId), ex.getExecution(q.id, userId), ex.getExecution(q.root, userId)]);
  assert.equal((await db.db.query("select count(*)::int n from execution_tasks where quote_root_id=$1", [q.root])).rows[0].n, 2);
  assert.equal(await ex.getExecution(randomUUID(), userId), null);
  assert.equal(await ex.getExecution("not-a-uuid", userId), null);
});

test("installation visits appear in the calendar range; list shows progress and the next visit", async () => {
  const q = await quote([[null, "أ"], [null, "ب"]]);
  const e = await full(q.id);
  await ex.updateTask(e.rootId, e.tasks[0].id, { status: "operational" }, userId);
  const v = await ex.addVisit(e.rootId, { date: "2099-03-10", note: "تركيب السكك" }, userId);
  await ex.addVisit(e.rootId, { date: "2099-05-01", note: "" }, userId);
  const inRange = await ex.installVisits("2099-03-01", "2099-04-01");
  assert.deepEqual(inRange.map((x) => [x.date, x.note, x.clientName, x.quoteRootId]), [["2099-03-10", "تركيب السكك", "عميل تنفيذ", q.root]]);
  await ex.setVisitStatus(e.rootId, v.id, "done");
  const list = await ex.listExecutions();
  const row = list.find((x) => x.rootId === q.root)!;
  assert.deepEqual([row.started, row.tasks, row.completion, row.nextVisit], [true, 2, 50, "2099-05-01"]);
  await ex.deleteVisit(e.rootId, v.id);
  assert.equal((await ex.installVisits("2099-03-01", "2099-04-01")).length, 0);
  await assert.rejects(ex.deleteVisit(e.rootId, v.id), /غير موجودة/);
});
