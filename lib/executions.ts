import type { PoolClient } from "pg";
import { pool, withTx } from "./db";
import { HttpError } from "./errors";
import { completionFor, type Execution, type ExecutionStatus, type ExecutionTask, type ExecutionVisit, type InstallVisit } from "./execution-types";

/**
 * متابعة تنفيذ العروض المعمَّدة (db/migrations/046_execution_tracking.sql).
 *  - التنفيذ متاح لعرض معتمد حالته «تم التعميد» أو «تم التنفيذ».
 *  - بنود التنفيذ تُنسخ من أصناف المراجعة المعتمدة الحالية عند أول فتح، وتُزامَن إن صدرت مراجعة معتمدة أحدث:
 *    البند يُطابَق بالمرحلة والاسم والوحدة (أول مطابق لم يُستعمل) فتبقى حالته ونسبته وملاحظاته؛ الجديد يُضاف؛
 *    وما لم يعد في العرض يُعلَّم orphaned (يُعرض للقراءة) ولا يُحذف.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACTIVE = `('approved','executed')`;

type Head = { root: string; docId: string; serial: string | null; title: string; clientName: string; projectLocation: string; quoteStatus: string };

/** العرض بمعرّف أي مراجعة منه أو بمعرّف أصله: مراجعته المعتمدة الحالية وحالته */
async function quoteHead(id: string, q: PoolClient | typeof pool = pool): Promise<Head | null> {
  if (!UUID.test(id)) return null;
  const { rows } = await q.query(
    `select d.root_id, d.id, d.serial_number, d.title, d.project_location, cl.name as client_name, coalesce(t.status, 'prepared') as qs
       from documents d join clients cl on cl.id = d.client_id left join quote_tracking t on t.root_id = d.root_id
      where d.doc_type = 'quote' and d.status = 'confirmed' and d.root_id = (select root_id from documents where id = $1 or root_id = $1 limit 1)`, [id]);
  const r = rows[0];
  return r ? { root: r.root_id, docId: r.id, serial: r.serial_number, title: r.title, clientName: r.client_name, projectLocation: r.project_location ?? "", quoteStatus: r.qs } : null;
}

const key = (section: string | null, description: string, unit: string) => JSON.stringify([section ?? "", description.trim(), unit.trim()]);

/** ينشئ التنفيذ أو يزامن بنوده مع المراجعة المعتمدة الحالية (في معاملة، بقفل صف التنفيذ) */
async function sync(c: PoolClient, h: Head, userId: string | null) {
  await c.query(`insert into executions (quote_root_id, started_by) values ($1, $2) on conflict do nothing`, [h.root, userId]);
  const ex = (await c.query(`select source_doc_id from executions where quote_root_id = $1 for update`, [h.root])).rows[0];
  if (ex.source_doc_id === h.docId) return;
  const items = (await c.query(`select position, section, description, unit, quantity from document_items where document_id = $1 order by position`, [h.docId])).rows;
  const tasks = (await c.query(`select id, section, description, unit from execution_tasks where quote_root_id = $1 order by orphaned, position`, [h.root])).rows;
  const pool_ = new Map<string, string[]>();
  for (const t of tasks) { const k = key(t.section, t.description, t.unit); pool_.set(k, [...(pool_.get(k) ?? []), t.id]); }
  const kept = new Set<string>();
  for (const it of items) {
    const match = pool_.get(key(it.section, it.description, it.unit))?.shift();
    if (match) {
      kept.add(match);
      await c.query(`update execution_tasks set position = $2, section = $3, quantity = $4, orphaned = false where id = $1`, [match, it.position, it.section, it.quantity]);
    } else {
      const id = (await c.query(`insert into execution_tasks (quote_root_id, position, section, description, unit, quantity, updated_by) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [h.root, it.position, it.section, it.description, it.unit, it.quantity, userId])).rows[0].id;
      kept.add(id);
    }
  }
  await c.query(`update execution_tasks set orphaned = true where quote_root_id = $1 and not (id = any($2::uuid[]))`, [h.root, [...kept]]);
  await c.query(`update executions set source_doc_id = $2 where quote_root_id = $1`, [h.root, h.docId]);
}

/** التنفيذ كاملاً (يُنشأ أو يُزامَن أولاً). null: لا عرض معتمد بهذا المعرّف. notApproved: العرض لم يُعمَّد */
export async function getExecution(id: string, userId: string | null): Promise<Execution | { notApproved: Head } | null> {
  const h = await quoteHead(id);
  if (!h) return null;
  if (!["approved", "executed"].includes(h.quoteStatus)) {
    // عرض سبق تنفيذه ثم أُعيدت حالته: يُعرض ما سُجِّل دون مزامنة؛ وإلا فلا تنفيذ بعد
    const started = (await pool.query(`select 1 from executions where quote_root_id = $1`, [h.root])).rowCount;
    if (!started) return { notApproved: h };
  } else await withTx((c) => sync(c, h, userId));
  const [ex, tasks, visits] = await Promise.all([
    pool.query(`select started_at from executions where quote_root_id = $1`, [h.root]),
    pool.query(`select t.*, u.display_name from execution_tasks t left join users u on u.id = t.updated_by where t.quote_root_id = $1 order by t.orphaned, t.position`, [h.root]),
    pool.query(`select id, visit_date::text as date, note, status from execution_visits where quote_root_id = $1 order by visit_date, created_at`, [h.root]),
  ]);
  return {
    rootId: h.root, docId: h.docId, serial: h.serial, title: h.title, clientName: h.clientName, projectLocation: h.projectLocation,
    quoteStatus: h.quoteStatus === "executed" ? "executed" : "approved", startedAt: new Date(ex.rows[0].started_at).toISOString(),
    revised: tasks.rows.some((t) => t.orphaned),
    tasks: tasks.rows.map(taskOf), visits: visits.rows.map((v): ExecutionVisit => ({ id: v.id, date: v.date, note: v.note, status: v.status })),
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- صف SQL
const taskOf = (t: any): ExecutionTask => ({
  id: t.id, position: t.position, section: t.section, description: t.description, unit: t.unit, quantity: Number(t.quantity),
  status: t.status, completion: t.completion, notes: t.notes, orphaned: t.orphaned, updatedAt: new Date(t.updated_at).toISOString(), updatedBy: t.display_name ?? null,
});

/** تحديث بند: تغيير الحالة بلا نسبة صريحة يرفع النسبة إلى المقترحة لها (completionFor). بنود لم تعد في العرض للقراءة فقط */
export async function updateTask(root: string, taskId: string, patch: { status?: ExecutionStatus; completion?: number; notes?: string }, userId: string): Promise<ExecutionTask> {
  if (!UUID.test(root) || !UUID.test(taskId)) throw new HttpError(404, "البند غير موجود");
  return withTx(async (c) => {
    const t = (await c.query(`select status, completion, orphaned from execution_tasks where id = $1 and quote_root_id = $2 for update`, [taskId, root])).rows[0];
    if (!t) throw new HttpError(404, "البند غير موجود (ربما أُزيل من العرض)");
    if (t.orphaned) throw new HttpError(409, "هذا البند لم يعد في عرض السعر، فلا يُعدَّل");
    const status = patch.status ?? t.status;
    const completion = patch.completion ?? (patch.status && patch.status !== t.status ? completionFor(patch.status, t.completion) : t.completion);
    await c.query(`update execution_tasks set status = $2, completion = $3, notes = coalesce($4, notes), updated_by = $5, updated_at = now() where id = $1`,
      [taskId, status, completion, patch.notes ?? null, userId]);
    const row = (await c.query(`select t.*, u.display_name from execution_tasks t left join users u on u.id = t.updated_by where t.id = $1`, [taskId])).rows[0];
    return taskOf(row);
  });
}

async function requireExecution(root: string) {
  if (!UUID.test(root) || !(await pool.query(`select 1 from executions where quote_root_id = $1`, [root])).rowCount) throw new HttpError(404, "التنفيذ غير موجود");
}
export async function addVisit(root: string, v: { date: string; note: string }, userId: string): Promise<ExecutionVisit> {
  await requireExecution(root);
  const r = (await pool.query(`insert into execution_visits (quote_root_id, visit_date, note, created_by) values ($1, $2, $3, $4) returning id, visit_date::text as date, note, status`,
    [root, v.date, v.note, userId])).rows[0];
  return { id: r.id, date: r.date, note: r.note, status: r.status };
}
export async function setVisitStatus(root: string, visitId: string, status: "scheduled" | "done"): Promise<void> {
  if (!UUID.test(visitId)) throw new HttpError(404, "الزيارة غير موجودة");
  const r = await pool.query(`update execution_visits set status = $3 where id = $1 and quote_root_id = $2`, [visitId, root, status]);
  if (!r.rowCount) throw new HttpError(404, "الزيارة غير موجودة");
}
export async function deleteVisit(root: string, visitId: string): Promise<{ date: string }> {
  if (!UUID.test(visitId)) throw new HttpError(404, "الزيارة غير موجودة");
  const r = await pool.query(`delete from execution_visits where id = $1 and quote_root_id = $2 returning visit_date::text as date`, [visitId, root]);
  if (!r.rowCount) throw new HttpError(404, "الزيارة غير موجودة");
  return { date: r.rows[0].date };
}

/** زيارات التركيب في نطاق التقويم [start, end) */
export async function installVisits(start: string, end: string): Promise<InstallVisit[]> {
  const { rows } = await pool.query(
    `select v.id, v.quote_root_id, v.visit_date::text as date, v.note, v.status, d.serial_number, d.title, nullif(btrim(d.internal_name), '') as internal_name, cl.name as client_name
       from execution_visits v
       join lateral (select serial_number, title, client_id, internal_name from documents where root_id = v.quote_root_id order by (status = 'confirmed') desc, revision desc limit 1) d on true
       join clients cl on cl.id = d.client_id
      where v.visit_date >= $1::date and v.visit_date < $2::date order by v.visit_date`, [start, end]);
  return rows.map((r) => ({ id: r.id, quoteRootId: r.quote_root_id, date: r.date, note: r.note, status: r.status, clientName: r.client_name, internalName: r.internal_name, serial: r.serial_number, title: r.title }));
}

export type ExecutionSummary = { rootId: string; serial: string | null; title: string; clientName: string; quoteStatus: string; started: boolean;
  tasks: number; completion: number; failed: number; nextVisit: string | null };
/** قائمة التنفيذ: العروض المعمَّدة أو المنفَّذة (وما بدأ تنفيذه)، بنسبة إنجازها وأقرب زيارة تركيب */
export async function listExecutions(): Promise<ExecutionSummary[]> {
  const { rows } = await pool.query(
    `select d.root_id, d.serial_number, d.title, cl.name as client_name, coalesce(q.status, 'prepared') as qs, e.quote_root_id is not null as started,
            (select count(*)::int from execution_tasks t where t.quote_root_id = d.root_id and not t.orphaned) as tasks,
            coalesce((select round(avg(t.completion))::int from execution_tasks t where t.quote_root_id = d.root_id and not t.orphaned), 0) as completion,
            (select count(*)::int from execution_tasks t where t.quote_root_id = d.root_id and not t.orphaned and t.status = 'failed') as failed,
            (select min(v.visit_date)::text from execution_visits v where v.quote_root_id = d.root_id and v.status = 'scheduled' and v.visit_date >= (now() at time zone 'Asia/Riyadh')::date) as next_visit
       from documents d join clients cl on cl.id = d.client_id
       left join quote_tracking q on q.root_id = d.root_id left join executions e on e.quote_root_id = d.root_id
      where d.doc_type = 'quote' and d.status = 'confirmed' and (q.status in ${ACTIVE} or e.quote_root_id is not null)
      order by (q.status = 'executed'), d.confirmed_at desc`);
  return rows.map((r) => ({ rootId: r.root_id, serial: r.serial_number, title: r.title, clientName: r.client_name, quoteStatus: r.qs, started: r.started,
    tasks: r.tasks, completion: r.completion, failed: r.failed, nextVisit: r.next_visit }));
}
