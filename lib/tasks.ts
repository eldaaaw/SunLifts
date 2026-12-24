import type { PoolClient } from "pg";
import { pool, withTx } from "./db";
import { HttpError } from "./errors";
import type { SessionUser } from "./permissions";
import { notifyUser, withdrawUnread } from "./user-notifications";
import { todayRiyadh } from "./dates";

// المهام: موعد استحقاق (تاريخ، ووقت اختياري)، ومسؤول واحد أو أكثر، ومهام فرعية لكل منها مسؤول اختياري،
// وربط اختياري بعميل أو بعقد (أحدهما).
// الصلاحيات تُفرض هنا لا في الواجهة: المدير يرى كل المهام ويعيّن من يشاء (للمهمة ولمهامها الفرعية)،
// وغيره يرى ما أُسند إليه (المهمة أو إحدى مهامها الفرعية) ويعمل عليه دون تغيير الإسناد، وما ينشئه يُسند إليه.

export type TaskPerson = { id: string; name: string };
export type Subtask = { id: string; title: string; done: boolean; assigneeId: string | null; assigneeName: string | null };
export type Task = {
  id: string; title: string; notes: string;
  dueDate: string; dueTime: string | null;   // YYYY-MM-DD و HH:MM بتوقيت الرياض
  high: boolean;
  assignees: TaskPerson[];
  subtasks: Subtask[];
  /** العميل المرتبط مباشرة، أو عميل العقد المرتبط */
  clientId: string | null; clientName: string | null;
  contractId: string | null; contractSerial: string | null;
  doneAt: string | null; doneByName: string | null; createdBy: string | null;
};
export type SubtaskInput = { id: string | null; title: string; done: boolean; assigneeId: string | null };
export type TaskInput = {
  title: string; notes: string; dueDate: string; dueTime: string | null; high: boolean;
  assigneeIds: string[]; subtasks: SubtaskInput[]; clientId: string | null; contractId: string | null;
};
export type TaskOption = TaskPerson;
/** عقد يمكن ربط المهمة به: الرقم والعميل والموقع للبحث */
export type ContractOption = { id: string; serial: string; legacy: string | null; internalName: string | null; client: string; site: string };

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const NOT_FOUND = "المهمة غير موجودة (ربما حُذفت)";
/** المكتملة تبقى في لوحة المهام 72 ساعة من إنجازها، ثم تنتقل إلى «أرشيف المهام» (/tasks/archive) */
export const ARCHIVE_AFTER_HOURS = 72;
const ARCHIVE_LIMIT = 300;
const MAX_ASSIGNEES = 20, MAX_SUBTASKS = 50;
const personName = (alias: string) => `coalesce(nullif(${alias}.display_name, ''), ${alias}.username)`;

// العقد: نسخته المعتمدة الحالية (للرقم وعميله). المسؤولون والمهام الفرعية مجمّعة JSON بترتيبها
const SELECT = `select t.id, t.title, t.notes, to_char(t.due_date, 'YYYY-MM-DD') due_date, to_char(t.due_time, 'HH24:MI') due_time, t.high_priority,
    coalesce((select json_agg(json_build_object('id', u.id, 'name', ${personName("u")}) order by ${personName("u")})
                from task_assignees ta join users u on u.id = ta.user_id where ta.task_id = t.id), '[]') assignees,
    coalesce((select json_agg(json_build_object('id', s.id, 'title', s.title, 'done', s.done_at is not null, 'assigneeId', s.assignee_id, 'assigneeName', ${personName("su")}) order by s.position, s.created_at)
                from task_subtasks s left join users su on su.id = s.assignee_id where s.task_id = t.id), '[]') subtasks,
    coalesce(t.client_id, k.client_id) client_id, coalesce(c.name, kc.name) client_name,
    case when k.serial_number is not null then t.contract_root end contract_id, k.serial_number contract_serial,
    t.done_at, (select ${personName("db")} from users db where db.id = t.done_by) done_by_name, t.created_by
  from tasks t left join clients c on c.id = t.client_id
  left join lateral (select d.serial_number, d.client_id from documents d where d.root_id = t.contract_root and d.doc_type = 'contract' and d.status = 'confirmed' limit 1) k on true
  left join clients kc on kc.id = k.client_id`;
// ما يراه غير المدير: مهمة أُسندت إليه، أو مهمة فيها مهمة فرعية مسندة إليه ($1 = هو المدير، $2 = معرّفه)
const VISIBLE = `($1::boolean or exists (select 1 from task_assignees ta where ta.task_id = t.id and ta.user_id = $2)
                  or exists (select 1 from task_subtasks s where s.task_id = t.id and s.assignee_id = $2))`;

type Row = { id: string; title: string; notes: string; due_date: string; due_time: string | null; high_priority: boolean; assignees: TaskPerson[]; subtasks: Subtask[]; client_id: string | null; client_name: string | null; contract_id: string | null; contract_serial: string | null; done_at: Date | null; done_by_name: string | null; created_by: string | null };
const toTask = (r: Row): Task => ({
  id: r.id, title: r.title, notes: r.notes, dueDate: r.due_date, dueTime: r.due_time, high: r.high_priority,
  assignees: r.assignees, subtasks: r.subtasks,
  clientId: r.client_id, clientName: r.client_name, contractId: r.contract_id, contractSerial: r.contract_serial,
  doneAt: r.done_at ? r.done_at.toISOString() : null, doneByName: r.done_by_name, createdBy: r.created_by,
});

type Viewer = Pick<SessionUser, "id" | "isAdmin">;

/** المفتوحة بترتيب الاستحقاق (الأولوية العالية أولاً في الموعد نفسه)، ثم المكتملة خلال آخر 72 ساعة */
export async function listTasks(me: Viewer): Promise<Task[]> {
  const { rows } = await pool.query(`${SELECT}
    where (t.done_at is null or t.done_at > now() - interval '${ARCHIVE_AFTER_HOURS} hours') and ${VISIBLE}
    order by t.done_at desc nulls first, t.due_date, t.due_time nulls first, t.high_priority desc, t.created_at`, [me.isAdmin, me.id]);
  return rows.map(toTask);
}

/** الأرشيف: المكتملة منذ أكثر من 72 ساعة، الأحدث إنجازاً أولاً (بالصلاحيات نفسها) */
export async function listArchivedTasks(me: Viewer): Promise<{ tasks: Task[]; total: number }> {
  const where = `t.done_at <= now() - interval '${ARCHIVE_AFTER_HOURS} hours' and ${VISIBLE}`;
  const [{ rows }, count] = await Promise.all([
    pool.query(`${SELECT} where ${where} order by t.done_at desc limit ${ARCHIVE_LIMIT}`, [me.isAdmin, me.id]),
    pool.query(`select count(*) n from tasks t where ${where}`, [me.isAdmin, me.id]),
  ]);
  return { tasks: rows.map(toTask), total: Number(count.rows[0].n) };
}

/**
 * المهام غير المكتملة التي تنتظر هذا المستخدم: مسندة إليه، أو فيها مهمة فرعية مسندة إليه لم تُنجز بعد.
 * (لوحة الملخص، وشارة الجرس، ومنبثقة الإشعارات)
 */
export async function countPendingTasks(userId: string): Promise<number> {
  const { rows } = await pool.query(
    `select count(*) n from tasks t where t.done_at is null and (
       exists (select 1 from task_assignees ta where ta.task_id = t.id and ta.user_id = $1)
       or exists (select 1 from task_subtasks s where s.task_id = t.id and s.assignee_id = $1 and s.done_at is null))`, [userId]);
  return Number(rows[0].n);
}

/**
 * تقدّم مهام هذا المستخدم (حلقة بطاقة الترحيب): كم أُنجز اليوم من مجموع (ما أُنجز اليوم + كل ما زال مفتوحاً،
 * المتأخر والمستحق اليوم والقادم). upcoming = المفتوحة التي موعدها بعد اليوم. today = YYYY-MM-DD بتوقيت الرياض
 */
export async function todayTaskProgress(userId: string, today: string): Promise<{ done: number; total: number; upcoming: number }> {
  // المفتوحة كلها تُحسب فور إسنادها، ومنها القادمة (موعدها بعد اليوم): مهمة الأحد القادم تظهر الآن 0/1
  const { rows } = await pool.query(
    `select count(*) filter (where t.done_at is not null) done, count(*) total,
            count(*) filter (where t.done_at is null and t.due_date > $2::date) upcoming
       from tasks t
      where (t.done_at is null or (t.done_at at time zone 'Asia/Riyadh')::date = $2::date)
        and (exists (select 1 from task_assignees ta where ta.task_id = t.id and ta.user_id = $1)
             or exists (select 1 from task_subtasks s where s.task_id = t.id and s.assignee_id = $1))`, [userId, today]);
  return { done: Number(rows[0].done), total: Number(rows[0].total), upcoming: Number(rows[0].upcoming) };
}

// العقود المعتمدة غير الملغاة فقط (الأحدث أولاً)
const CONTRACTS = `select d.root_id id, d.serial_number serial, d.legacy_contract_number legacy, d.internal_name "internalName", c.name client, coalesce(d.project_location, '') site
  from documents d join clients c on c.id = d.client_id left join contract_tracking tr on tr.root_id = d.root_id
  where d.doc_type = 'contract' and d.status = 'confirmed' and coalesce(tr.state, 'active') <> 'cancelled'`;

export async function taskOptions(): Promise<{ users: TaskOption[]; clients: TaskOption[]; contracts: ContractOption[] }> {
  const [users, clients, contracts] = await Promise.all([
    pool.query(`select id, ${personName("users")} name from users where active order by 2`),
    pool.query(`select id, name from clients order by name`),
    pool.query(`${CONTRACTS} order by d.confirmed_at desc nulls last`),
  ]);
  return { users: users.rows, clients: clients.rows, contracts: contracts.rows };
}

/** المهمة إن كان المستخدم يراها؛ مهمة غيره تُعامل كأنها غير موجودة (لا يُكشف وجودها) */
async function getTask(id: string, me: Viewer): Promise<Task> {
  const r = isUuid(id) ? (await pool.query(`${SELECT} where t.id = $3 and ${VISIBLE}`, [me.isAdmin, me.id, id])).rows[0] : null;
  if (!r) throw new HttpError(404, NOT_FOUND);
  return toTask(r);
}

const uuidList = (v: unknown, what: string): string[] => {
  if (v == null) return [];
  if (!Array.isArray(v) || !v.every(isUuid)) throw new HttpError(400, `${what} غير صحيح`);
  return [...new Set(v)];
};

/** يتحقق من بيانات المهمة ويعيدها منظّفة */
export function checkTaskInput(v: Record<string, unknown>): TaskInput {
  const title = String(v.title ?? "").replace(/\s+/g, " ").trim();
  if (!title) throw new HttpError(400, "اكتب عنوان المهمة");
  if (title.length > 200) throw new HttpError(400, "العنوان طويل جداً (الحد 200 حرف)");
  const notes = String(v.notes ?? "").replace(/\r\n/g, "\n").trim();
  if (notes.length > 2000) throw new HttpError(400, "التفاصيل طويلة جداً (الحد 2000 حرف)");
  const dueDate = String(v.dueDate ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) || Number.isNaN(Date.parse(dueDate))) throw new HttpError(400, "اختر تاريخ الاستحقاق");
  const t = v.dueTime ? String(v.dueTime) : "";
  if (t && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new HttpError(400, "الوقت غير صحيح");
  const assigneeIds = uuidList(v.assigneeIds, "المسؤول");
  if (assigneeIds.length > MAX_ASSIGNEES) throw new HttpError(400, `الحد ${MAX_ASSIGNEES} مسؤولاً`);

  if (v.subtasks != null && !Array.isArray(v.subtasks)) throw new HttpError(400, "المهام الفرعية غير صحيحة");
  const subtasks = ((v.subtasks ?? []) as Record<string, unknown>[]).map((s): SubtaskInput => {
    const st = String(s?.title ?? "").replace(/\s+/g, " ").trim();
    if (!st) throw new HttpError(400, "عنوان المهمة الفرعية فارغ");
    if (st.length > 200) throw new HttpError(400, "عنوان مهمة فرعية طويل جداً (الحد 200 حرف)");
    if (s.id != null && !isUuid(s.id)) throw new HttpError(400, "مهمة فرعية غير صحيحة");
    if (s.assigneeId != null && !isUuid(s.assigneeId)) throw new HttpError(400, "مسؤول المهمة الفرعية غير صحيح");
    return { id: isUuid(s.id) ? s.id : null, title: st, done: s.done === true, assigneeId: isUuid(s.assigneeId) ? s.assigneeId : null };
  });
  if (subtasks.length > MAX_SUBTASKS) throw new HttpError(400, `الحد ${MAX_SUBTASKS} مهمة فرعية`);

  if (v.clientId != null && v.clientId !== "" && !isUuid(v.clientId)) throw new HttpError(400, "العميل غير صحيح");
  if (v.contractId != null && v.contractId !== "" && !isUuid(v.contractId)) throw new HttpError(400, "العقد غير صحيح");
  const contractId = isUuid(v.contractId) ? v.contractId : null;
  return {
    title, notes, dueDate, dueTime: t || null, high: v.high === true, assigneeIds, subtasks,
    // ربط واحد: العقد يكفي (عميله يُعرض منه)
    clientId: !contractId && isUuid(v.clientId) ? v.clientId : null, contractId,
  };
}

// كل من يُسند إليه حساب فعّال، والعميل والعقد موجودان (العقد معتمداً غير ملغى)
async function checkRefs(i: TaskInput) {
  const people = [...new Set([...i.assigneeIds, ...i.subtasks.flatMap((s) => (s.assigneeId ? [s.assigneeId] : []))])];
  if (people.length) {
    const n = Number((await pool.query(`select count(*) n from users where id = any($1::uuid[]) and active`, [people])).rows[0].n);
    if (n !== people.length) throw new HttpError(400, "أحد المسؤولين غير موجود أو موقوف");
  }
  if (i.clientId && !(await pool.query(`select 1 from clients where id = $1`, [i.clientId])).rowCount) throw new HttpError(400, "العميل غير موجود");
  if (i.contractId && !(await pool.query(`${CONTRACTS} and d.root_id = $1`, [i.contractId])).rowCount) throw new HttpError(400, "العقد غير موجود أو ملغى");
}

/**
 * غير المدير لا يغيّر الإسناد: مهمته الجديدة له وحده، وفي التعديل يبقى المسؤولون كما هم،
 * ومسؤول كل مهمة فرعية قائمة يبقى، والمهام الفرعية الجديدة بلا مسؤول.
 */
function scoped(i: TaskInput, me: Viewer, existing: Task | null): TaskInput {
  if (me.isAdmin) return i;
  const kept = new Map(existing?.subtasks.map((s) => [s.id, s.assigneeId]) ?? []);
  return {
    ...i,
    assigneeIds: existing ? existing.assignees.map((a) => a.id) : [me.id],
    subtasks: i.subtasks.map((s) => ({ ...s, assigneeId: s.id && kept.has(s.id) ? kept.get(s.id)! : null })),
  };
}

/** يستبدل المسؤولين والمهام الفرعية بما في النموذج (بترتيبه). المهمة الفرعية المنجزة تحتفظ بوقت إنجازها الأول */
async function saveParts(c: PoolClient, taskId: string, i: TaskInput) {
  await c.query(`delete from task_assignees where task_id = $1`, [taskId]);
  if (i.assigneeIds.length) await c.query(`insert into task_assignees (task_id, user_id) select $1, unnest($2::uuid[])`, [taskId, i.assigneeIds]);
  const keep = i.subtasks.flatMap((s) => (s.id ? [s.id] : []));
  await c.query(`delete from task_subtasks where task_id = $1 and not (id = any($2::uuid[]))`, [taskId, keep]);
  for (const [pos, s] of i.subtasks.entries()) {
    const updated = s.id ? (await c.query(
      `update task_subtasks set title = $3, position = $4, assignee_id = $5, done_at = case when $6 then coalesce(done_at, now()) end where id = $1 and task_id = $2`,
      [s.id, taskId, s.title, pos, s.assigneeId, s.done])).rowCount : 0;
    // معرّف لا يخص هذه المهمة (أو حُذف): تُضاف من جديد
    if (!updated) await c.query(
      `insert into task_subtasks (task_id, title, position, assignee_id, done_at) values ($1, $2, $3, $4, case when $5 then now() end)`,
      [taskId, s.title, pos, s.assigneeId, s.done]);
  }
}

/* ---------- إشعارات الإسناد ----------
   من يُسند إليه (المهمة أو مهمة فرعية منها) يصله إشعار فوراً عند الحفظ، حتى لو كان موعدها بعد أيام
   («مهمة مجدولة لك: … · الأحد 15 نوفمبر»)، فلا ينتظر حلول الموعد ليعرف بها. ولا إشعار لمن أسند لنفسه. */

/** «اليوم»، «غداً»، أو «الأحد 15 نوفمبر» (+ الوقت إن وُجد) بتوقيت الرياض */
export function dueLabel(dueDate: string, dueTime: string | null, today = todayRiyadh()): string {
  const day = (iso: string) => Date.parse(`${iso}T12:00:00Z`) / 86_400_000;
  const diff = Math.round(day(dueDate) - day(today));
  const d = diff === 0 ? "اليوم" : diff === 1 ? "غداً"
    : new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${dueDate}T12:00:00Z`));
  return dueTime ? `${d} ${dueTime}` : d;
}
/** كل من له نصيب في المهمة: مسؤولوها ومسؤولو مهامها الفرعية */
const involved = (i: Pick<TaskInput, "assigneeIds" | "subtasks">) =>
  new Set([...i.assigneeIds, ...i.subtasks.flatMap((s) => (s.assigneeId ? [s.assigneeId] : []))]);

async function notifyAssigned(c: PoolClient, taskId: string, i: TaskInput, users: Iterable<string>, me: Viewer, kind: "task.assigned" | "task.rescheduled") {
  const today = todayRiyadh();
  const future = i.dueDate > today;
  const when = dueLabel(i.dueDate, i.dueTime, today);
  const title = kind === "task.rescheduled" ? `تغيّر موعد المهمة: ${i.title} · ${when}`
    : future ? `مهمة مجدولة لك: ${i.title} · ${when}` : `أُسندت إليك مهمة: ${i.title} · ${when}`;
  for (const userId of users) {
    if (userId === me.id) continue;
    // إشعار واحد غير مقروء لكل مهمة ومستخدم: الأحدث يحل محل السابق
    await c.query(`delete from user_notifications where user_id = $1 and ref_id = $2 and kind in ('task.assigned', 'task.rescheduled') and read_at is null`, [userId, taskId]);
    await notifyUser({ userId, kind, refId: taskId, actorId: me.id, title, href: "/tasks" }, c);
  }
}

export async function createTask(input: TaskInput, me: Viewer): Promise<Task> {
  const i = scoped(input, me, null);
  await checkRefs(i);
  const id = await withTx(async (c) => {
    const { rows } = await c.query(
      `insert into tasks (title, notes, due_date, due_time, high_priority, client_id, contract_root, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [i.title, i.notes, i.dueDate, i.dueTime, i.high, i.clientId, i.contractId, me.id]);
    await saveParts(c, rows[0].id, i);
    await notifyAssigned(c, rows[0].id, i, involved(i), me, "task.assigned");
    return rows[0].id as string;
  });
  return getTask(id, me);
}

export async function updateTask(id: string, input: TaskInput, me: Viewer): Promise<Task> {
  const existing = await getTask(id, me);
  const i = scoped(input, me, existing);
  await checkRefs(i);
  await withTx(async (c) => {
    const { rowCount } = await c.query(
      `update tasks set title=$2, notes=$3, due_date=$4, due_time=$5, high_priority=$6, client_id=$7, contract_root=$8, updated_at=now() where id=$1`,
      [id, i.title, i.notes, i.dueDate, i.dueTime, i.high, i.clientId, i.contractId]);
    if (!rowCount) throw new HttpError(404, NOT_FOUND);
    await saveParts(c, id, i);
    // المضافون الجدد: إشعار إسناد. الباقون: إشعار إن تغيّر الموعد. من أُزيل: يُسحب إشعاره غير المقروء
    const before = involved({ assigneeIds: existing.assignees.map((a) => a.id), subtasks: existing.subtasks.map((s) => ({ id: s.id, title: s.title, done: s.done, assigneeId: s.assigneeId })) });
    const after = involved(i);
    if (!existing.doneAt) {
      await notifyAssigned(c, id, i, [...after].filter((u) => !before.has(u)), me, "task.assigned");
      if (existing.dueDate !== i.dueDate || existing.dueTime !== i.dueTime)
        await notifyAssigned(c, id, i, [...after].filter((u) => before.has(u)), me, "task.rescheduled");
    }
    const removed = [...before].filter((u) => !after.has(u));
    if (removed.length) await c.query(`delete from user_notifications where ref_id = $1 and user_id = any($2::uuid[]) and kind in ('task.assigned', 'task.rescheduled') and read_at is null`, [id, removed]);
  });
  return getTask(id, me);
}

/**
 * إنجاز المهمة (يُسجَّل وقته ومن أنجزها) أو إعادة فتحها.
 * من أنجز مهمة أنشأها غيره (أسندها إليه) يصل إشعار لمنشئها: «تم إنجاز المهمة: … بواسطة …».
 * وإعادة الفتح (مثل «تراجع» بعد الإنجاز مباشرة) تسحب ذلك الإشعار إن لم يُقرأ بعد.
 */
export async function setTaskDone(id: string, done: boolean, me: Viewer): Promise<Task> {
  await getTask(id, me);
  await withTx(async (c) => {
    if (done) {
      // يتغير فقط إن لم تكن منجزة أصلاً: لا إشعار مكرر لضغطة ثانية
      const t = (await c.query(`update tasks set done_at = now(), done_by = $2, updated_at = now() where id = $1 and done_at is null returning title, created_by`, [id, me.id])).rows[0];
      if (t?.created_by && t.created_by !== me.id) {
        const who = (await c.query(`select ${personName("users")} name from users where id = $1`, [me.id])).rows[0]?.name ?? "";
        await notifyUser({ userId: t.created_by, kind: "task.done", refId: id, actorId: me.id, title: `تم إنجاز المهمة: ${t.title} بواسطة ${who}`, href: "/tasks" }, c);
      }
    } else {
      const reopened = (await c.query(`update tasks set done_at = null, done_by = null, updated_at = now() where id = $1 and done_at is not null returning id`, [id])).rowCount;
      if (reopened) await withdrawUnread("task.done", id, me.id, c);
    }
  });
  return getTask(id, me);
}

/** يحذف المهمة منشئُها (إن كانت ظاهرة له) أو المدير فقط. يعيد عنوانها (للسجل) */
export async function deleteTask(id: string, me: Viewer): Promise<string> {
  const t = await getTask(id, me);
  if (!me.isAdmin && t.createdBy !== me.id) throw new HttpError(403, "يحذف المهمة منشئها أو المدير فقط");
  await withTx(async (c) => {
    await c.query(`delete from tasks where id = $1`, [id]);
    // إشعارات مهمة لم تعد موجودة (غير المقروءة) لا معنى لها
    await c.query(`delete from user_notifications where ref_id = $1 and kind like 'task.%' and read_at is null`, [id]);
  });
  return t.title;
}
