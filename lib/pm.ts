import { db, withTx, type Queryable } from "./db";
import { BUILDING_DISPLAY, ELEVATOR_ORDER } from "./assets";
import { todayRiyadh } from "./dates";
import { HttpError } from "./errors";
import { storage } from "./storage";
import { afterCommitSweep, claimStored, discardStored, storeNew } from "./storage-gc";
import { forEachTenant } from "./tenants";
import { isPhotoFile } from "./upload-check";
import { skipFriday } from "./visit-types";
import { contractMapUrl } from "./visits";
import {
  completionProblem, MAX_ITEM_PHOTOS, MAX_PM_PHOTO_BYTES, MAX_SIGNATURE_BYTES, pmCompleteSchema, pmResultsSchema, pmScheduleSchema, pmScheduleUpdateSchema,
  type PmFrequency, type PmItem, type PmResults, type PmSchedule, type PmScheduleInput, type PmScheduleUpdate, type PmStats, type PmStatus, type PmTargetKind, type PmView, type PmVisitDetail, type PmVisitRow,
} from "./pm-types";

/**
 * الصيانة الوقائية (ترحيل 009): جداول لعقد أو مبنى أو مصعد، وزياراتها، وتنفيذ الفني لها.
 * مستقلة عن الزيارات الشهرية التلقائية (lib/visits.ts). الحالات: مجدولة ← جارية (البدء ينسخ بنود الفحص) ← مكتملة (نهائية).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const visitId = (id: string) => { if (!UUID.test(id)) throw new HttpError(404, "الزيارة غير موجودة"); return id; };
const iso = (d: Date | null) => d?.toISOString() ?? null;

/** زيارات منشأة الطلب (فتح الصفحة وبعد حفظ جدول، تعويضاً لأي تأخر في المهمة) */
export async function generatePmVisits(today = todayRiyadh()): Promise<number> {
  return Number((await db.query(`select generate_pm_visits($1::date) as n`, [today])).rows[0].n);
}
/** المهمة الدورية لكل المنشآت النشطة؛ الموقوفة لا تُزار (active_tenant_ids، ثم الدالة نفسها) */
export const runPmJob = (today = todayRiyadh()) => forEachTenant(() => generatePmVisits(today));

/* ---------------- الاستعلامات ---------------- */
// s = pm_schedules. وثيقة العقد الحالية، والمبنى (مباشرة أو مبنى المصعد)، والعميل من أيهما
const TARGET = `left join lateral (select id, client_id, status, serial_number, project_location, internal_name from documents
      where root_id = s.contract_root_id order by (status = 'confirmed') desc, revision desc limit 1) d on true
  left join contract_tracking ct on ct.root_id = s.contract_root_id
  left join elevators e on e.id = s.elevator_id
  left join buildings b on b.id = coalesce(s.building_id, e.building_id)
  left join clients cl on cl.id = coalesce(d.client_id, b.client_id)`;
const LIVE = `(s.active and (s.contract_root_id is null or (d.status = 'confirmed' and coalesce(ct.state, 'active') = 'active' and coalesce(ct.requires_periodic_visits, true))))`;
/** المفتوحة: الجارية دائماً، والمجدولة ما دام جدولها وعقده فعّالين (تختفي عند الإيقاف وتعود عند الاستئناف) */
export const OPEN = `(v.status = 'in_progress' or (v.status = 'scheduled' and ${LIVE}))`;

export async function listSchedules(today = todayRiyadh()): Promise<PmSchedule[]> {
  const { rows } = await db.query(
    `select s.*, ${LIVE} as live, cl.name as client_name, coalesce(nullif(u.display_name, ''), u.username, '') as assigned_name,
            case when s.contract_root_id is not null then concat_ws(' · ', d.serial_number, nullif(btrim(coalesce(d.internal_name, '')), ''))
                 when s.elevator_id is not null then concat_ws(' — ', ${BUILDING_DISPLAY}, e.name_or_number) else ${BUILDING_DISPLAY} end as target_label,
            r.next_date, coalesce(r.overdue, 0) as overdue, r.last_done
       from pm_schedules s ${TARGET}
       left join users u on u.id = s.assigned_to
       left join lateral (
         select min(v.scheduled_date) filter (where ${OPEN}) as next_date,
                (count(*) filter (where ${OPEN} and v.scheduled_date < $1::date))::int as overdue,
                (max(v.completed_at) at time zone 'Asia/Riyadh')::date as last_done
           from pm_visits v where v.schedule_id = s.id) r on true
      order by s.active desc, r.next_date nulls last, s.title`, [today]);
  return rows.map((r) => ({
    id: r.id, title: r.title, frequency: r.frequency as PmFrequency, startDate: r.start_date, endDate: r.end_date, active: r.active, live: r.live,
    target: (r.contract_root_id ? "contract" : r.building_id ? "building" : "elevator") as PmTargetKind, targetLabel: r.target_label ?? "", clientName: r.client_name ?? "",
    assignedTo: r.assigned_to, assignedName: r.assigned_name, checklist: r.checklist, notes: r.notes,
    nextDate: r.next_date, overdue: r.overdue, lastDone: r.last_done,
  }));
}

/** الملخص: المتأخرة، واليوم، والأيام السبعة القادمة، والجارية، والمنجزة هذا الشهر (بتاريخ الرياض) */
export async function pmStats(today = todayRiyadh(), userId?: string): Promise<PmStats> {
  return (await db.query<PmStats>(
    `select (count(*) filter (where ${OPEN} and v.scheduled_date < $1::date))::int as overdue,
            (count(*) filter (where ${OPEN} and v.scheduled_date = $1::date))::int as today,
            (count(*) filter (where ${OPEN} and v.scheduled_date > $1::date and v.scheduled_date <= $1::date + 7))::int as week,
            (count(*) filter (where v.status = 'in_progress'))::int as "inProgress",
            (count(*) filter (where date_trunc('month', v.completed_at at time zone 'Asia/Riyadh') = date_trunc('month', $1::date::timestamp)))::int as "doneMonth"
       from pm_visits v join pm_schedules s on s.id = v.schedule_id ${TARGET}
      where $2::uuid is null or v.assigned_to = $2`, [today, userId ?? null])).rows[0];
}

export const VISIT = `select v.*, s.frequency, s.contract_root_id, s.building_id, s.elevator_id, s.checklist, s.notes as schedule_notes, ${LIVE} as live,
    cl.name as client_name, cl.phone as client_phone, coalesce(nullif(btrim(d.internal_name), ''), '') as internal_name,
    coalesce(nullif(b.address, ''), d.project_location, '') as address, coalesce(nullif(u.display_name, ''), u.username, '') as assigned_name,
    (select count(*)::int from pm_visit_items i where i.visit_id = v.id and i.result = 'fail') as failed
  from pm_visits v join pm_schedules s on s.id = v.schedule_id ${TARGET} left join users u on u.id = v.assigned_to`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mapRow = (r: any): PmVisitRow => ({
  id: r.id, title: r.title, siteName: r.site_name, internalName: r.internal_name, clientName: r.client_name ?? "", frequency: r.frequency,
  dueDate: r.due_date, date: r.scheduled_date, status: r.status as PmStatus, assignedTo: r.assigned_to, assignedName: r.assigned_name, failed: r.failed, completedAt: iso(r.completed_at),
});
export const PM_LIST_LIMIT = 200;
export async function listPmVisits(view: PmView, opts: { today?: string; userId?: string } = {}): Promise<PmVisitRow[]> {
  const cond: Record<PmView, string> = {
    open: OPEN,
    overdue: `${OPEN} and v.scheduled_date < $1::date`,
    today: `${OPEN} and v.scheduled_date = $1::date`,
    week: `${OPEN} and v.scheduled_date > $1::date and v.scheduled_date <= $1::date + 7`,
    in_progress: `v.status = 'in_progress' and $1::date is not null`,
    done: `v.status = 'completed' and $1::date is not null`,
  };
  const { rows } = await db.query(
    `${VISIT} where ($1::date is not null) and (${cond[view]}) and ($2::uuid is null or v.assigned_to = $2)
      order by ${view === "done" ? "v.completed_at desc" : "v.scheduled_date, v.site_name"} limit ${PM_LIST_LIMIT}`, [opts.today ?? todayRiyadh(), opts.userId ?? null]);
  return rows.map(mapRow);
}

/** مصاعد الهدف الآن بترتيبها الثابت */
async function targetElevators(s: { contract_root_id: string | null; building_id: string | null; elevator_id: string | null }, q: Queryable = db): Promise<{ id: string; label: string }[]> {
  const where = s.contract_root_id ? `e.id in (select elevator_id from contract_elevators_link where contract_root_id = $1)` : s.building_id ? `e.building_id = $1` : `e.id = $1`;
  return (await q.query(`select e.id, e.name_or_number || ' (' || e.serial_number || ')' as label from elevators e where ${where} order by ${ELEVATOR_ORDER}`,
    [s.contract_root_id ?? s.building_id ?? s.elevator_id])).rows;
}

export async function getPmVisit(id: string): Promise<PmVisitDetail | null> {
  if (!UUID.test(id)) return null;
  const r = (await db.query(`${VISIT} where v.id = $1`, [id])).rows[0];
  if (!r) return null;
  const [items, files, quote, mapUrl, elevators] = await Promise.all([
    db.query(`select id, elevator_label, label, result, note from pm_visit_items where visit_id = $1 order by position`, [id]),
    db.query(`select id, item_id, kind from pm_visit_attachments where visit_id = $1 order by created_at, id`, [id]),
    r.quote_root_id ? db.query(`select id, serial_number from documents where root_id = $1 order by (status = 'confirmed') desc, revision desc limit 1`, [r.quote_root_id]) : null,
    r.contract_root_id ? contractMapUrl(r.contract_root_id) : "",
    r.status === "scheduled" ? targetElevators(r) : [],
  ]);
  const photos = new Map<string, { id: string }[]>();
  for (const f of files.rows) if (f.item_id) (photos.get(f.item_id) ?? photos.set(f.item_id, []).get(f.item_id)!).push({ id: f.id });
  const q = quote?.rows[0];
  return {
    ...mapRow(r), scheduleId: r.schedule_id, version: r.version, notes: r.notes, address: r.address, clientPhone: r.client_phone ?? "", mapUrl, scheduleNotes: r.schedule_notes,
    live: r.live, technicianName: r.technician_name, startedAt: iso(r.started_at), signoffName: r.signoff_name, absentReason: r.signoff_absent_reason,
    signatureId: files.rows.find((f) => f.kind === "signature")?.id ?? null,
    items: items.rows.map((i): PmItem => ({ id: i.id, elevatorLabel: i.elevator_label, label: i.label, result: i.result, note: i.note, photos: photos.get(i.id) ?? [] })),
    preview: { elevators: elevators.map((e) => e.label), checks: r.checklist },
    quote: q ? { docId: q.id, serial: q.serial_number } : null,
  };
}

/* ---------------- خيارات النموذج ---------------- */
export type PmTargetOption = { id: string; label: string; clientName: string };
export async function pmTargetOptions(): Promise<Record<PmTargetKind, PmTargetOption[]>> {
  const [contracts, buildings, elevators] = await Promise.all([
    db.query(`select x.root_id as id, concat_ws(' · ', x.serial_number, nullif(btrim(coalesce(x.internal_name, '')), ''), nullif(btrim(coalesce(x.project_location, '')), '')) as label, c.name as "clientName"
                from documents x join clients c on c.id = x.client_id left join contract_tracking t on t.root_id = x.root_id
               where x.doc_type = 'contract' and x.status = 'confirmed' and coalesce(t.state, 'active') = 'active' and coalesce(t.requires_periodic_visits, true) order by x.confirmed_at desc nulls last`),
    db.query(`select b.id, ${BUILDING_DISPLAY} as label, c.name as "clientName" from buildings b join clients c on c.id = b.client_id order by b.name, b.label`),
    db.query(`select e.id, concat_ws(' — ', ${BUILDING_DISPLAY}, e.name_or_number || ' (' || e.serial_number || ')') as label, c.name as "clientName"
                from elevators e join buildings b on b.id = e.building_id join clients c on c.id = b.client_id order by b.name, b.label, ${ELEVATOR_ORDER}`),
  ]);
  return { contract: contracts.rows, building: buildings.rows, elevator: elevators.rows } as Record<PmTargetKind, PmTargetOption[]>;
}
const TECHNICIAN = `u.active and (r.is_admin or 'visits.manage' = any(r.permissions))`;
export async function pmTechnicians(): Promise<{ id: string; name: string }[]> {
  return (await db.query(`select u.id, coalesce(nullif(u.display_name, ''), u.username) as name from users u join roles r on r.id = u.role_id where ${TECHNICIAN} order by 2`)).rows as { id: string; name: string }[];
}
async function checkTechnician(id: string | null, q: Queryable) {
  if (id && !(await q.query(`select 1 from users u join roles r on r.id = u.role_id where u.id = $1 and ${TECHNICIAN}`, [id])).rowCount)
    throw new HttpError(400, "الفني المختار غير موجود أو لا يملك صلاحية تنفيذ الزيارات");
}

/* ---------------- الجداول ---------------- */
export async function createSchedule(raw: PmScheduleInput, userId: string | null): Promise<string> {
  const i = pmScheduleSchema.parse(raw);
  const id = await withTx(async (c) => {
    await checkTechnician(i.assignedTo, c);
    if (i.target === "contract") {
      if (!(await c.query(`select 1 from documents where id = $1 and root_id = id and doc_type = 'contract'`, [i.targetId])).rowCount) throw new HttpError(400, "العقد المختار غير موجود");
      if (!(await c.query(`select 1 from pm_contract_window($1)`, [i.targetId])).rowCount) throw new HttpError(409, "الجدول للعقود المعتمدة الفعّالة ذات الزيارات الدورية فقط");
    } else if (!(await c.query(`select 1 from ${i.target === "building" ? "buildings" : "elevators"} where id = $1`, [i.targetId])).rowCount)
      throw new HttpError(400, i.target === "building" ? "المبنى المختار غير موجود" : "المصعد المختار غير موجود");
    const col = { contract: "contract_root_id", building: "building_id", elevator: "elevator_id" }[i.target];
    return (await c.query(
      `insert into pm_schedules (title, ${col}, frequency, start_date, end_date, generate_from, assigned_to, checklist, notes, created_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10) returning id`,
      [i.title, i.targetId, i.frequency, i.startDate, i.endDate, todayRiyadh(), i.assignedTo, JSON.stringify(i.checklist), i.notes, userId])).rows[0].id as string;
  });
  await generatePmVisits();
  return id;
}

/** يعدّل الجدول. تغيير الدورية أو المدة أو الحالة يعيد حساب المواعيد القادمة فقط؛ الفائتة والجارية والمكتملة تبقى */
export async function updateSchedule(id: string, raw: PmScheduleUpdate): Promise<{ wasActive: boolean }> {
  if (!UUID.test(id)) throw new HttpError(404, "الجدول غير موجود");
  const i = pmScheduleUpdateSchema.parse(raw);
  const wasActive = await withTx(async (c) => {
    const cur = (await c.query(`select * from pm_schedules where id = $1 for update`, [id])).rows[0];
    if (!cur) throw new HttpError(404, "الجدول غير موجود");
    if (i.assignedTo !== cur.assigned_to) await checkTechnician(i.assignedTo, c);
    const replan = cur.frequency !== i.frequency || cur.start_date !== i.startDate || cur.end_date !== i.endDate || cur.active !== i.active;
    const today = todayRiyadh();
    await c.query(
      `update pm_schedules set title = $2, frequency = $3, start_date = $4, end_date = $5, assigned_to = $6, checklist = $7::jsonb, notes = $8, active = $9,
              generate_from = case when $10 then $11::date else generate_from end, updated_at = now() where id = $1`,
      [id, i.title, i.frequency, i.startDate, i.endDate, i.assignedTo, JSON.stringify(i.checklist), i.notes, i.active, replan, today]);
    if (replan) await c.query(`delete from pm_visits where schedule_id = $1 and status = 'scheduled' and due_date > $2::date`, [id, today]);
    // ما لم يبدأ يتبع اسم الجدول، وفنيَّه الجديد إن تغيّر (وإلا يبقى التكليف المعدَّل على الزيارة نفسها)
    await c.query(`update pm_visits set title = $2, assigned_to = case when $4 then $3::uuid else assigned_to end where schedule_id = $1 and status = 'scheduled'`,
      [id, i.title, i.assignedTo, i.assignedTo !== cur.assigned_to]);
    return cur.active as boolean;
  });
  await generatePmVisits();
  return { wasActive };
}

export async function deleteSchedule(id: string): Promise<string> {
  if (!UUID.test(id)) throw new HttpError(404, "الجدول غير موجود");
  return withTx(async (c) => {
    const cur = (await c.query(`select title from pm_schedules where id = $1 for update`, [id])).rows[0];
    if (!cur) throw new HttpError(404, "الجدول غير موجود (ربما حُذف)");
    // قفل الزيارات أولاً: زيارة تبدأ الآن لا تُحذف مع الجدول
    const visits = (await c.query(`select status from pm_visits where schedule_id = $1 for update`, [id])).rows;
    if (visits.some((v) => v.status !== "scheduled")) throw new HttpError(409, "للجدول زيارات بدأت أو اكتملت، فلا يُحذف حفاظاً على سجلها. أوقفه بدل ذلك.");
    await c.query(`delete from pm_schedules where id = $1`, [id]);
    return cur.title as string;
  });
}

/* ---------------- تنفيذ الزيارة ---------------- */
/** يقفل الزيارة ويتحقق من حالتها وإصدارها (لا كتابة فوق تعديل مستخدم آخر، ولا على زيارة مكتملة) */
async function lockVisit(c: Queryable, id: string, want: PmStatus, version?: number) {
  const v = (await c.query(`select * from pm_visits where id = $1 for update`, [visitId(id)])).rows[0];
  if (!v) throw new HttpError(404, "الزيارة غير موجودة");
  if (v.status === "completed") throw new HttpError(409, "الزيارة مكتملة وموقّعة؛ نتائجها محفوظة ولا تُعدَّل");
  if (v.status !== want) throw new HttpError(409, want === "in_progress" ? "ابدأ الزيارة أولاً" : "بدأت الزيارة بالفعل. حدّث الصفحة.");
  if (version !== undefined && v.version !== version) throw new HttpError(409, "تغيّرت الزيارة من مستخدم آخر أو نافذة أخرى. حدّث الصفحة ثم أعد المحاولة.");
  return v;
}

/** يبدأ الزيارة: ينسخ بنود الجدول لكل مصعد من مصاعد الهدف الآن، ومن بدأها بلا فني مكلَّف يصبح فنيها */
export async function startVisit(id: string, version: number, userId: string): Promise<void> {
  await withTx(async (c) => {
    const v = await lockVisit(c, id, "scheduled", version);
    if (v.scheduled_date > todayRiyadh()) throw new HttpError(400, "لم يحن موعد الزيارة بعد. غيّر موعدها إلى اليوم إن أردت تنفيذها الآن.");
    const s = (await c.query(`select s.*, ${LIVE} as live from pm_schedules s ${TARGET} where s.id = $1`, [v.schedule_id])).rows[0];
    if (!s.live) throw new HttpError(409, "جدول الصيانة موقوف أو عقده غير فعّال");
    const elevators = await targetElevators(s, c);
    // هدف بلا مصاعد مسجلة: قائمة واحدة للموقع
    const list = elevators.length ? elevators : [{ id: null, label: "الموقع" }];
    await c.query(
      `insert into pm_visit_items (visit_id, elevator_id, elevator_label, position, label)
       select $1, e.id, e.label, row_number() over (order by e.o, k.o), k.label
         from unnest($2::uuid[], $3::text[]) with ordinality e(id, label, o) cross join unnest($4::text[]) with ordinality k(label, o)`,
      [id, list.map((e) => e.id), list.map((e) => e.label), s.checklist]);
    await c.query(`update pm_visits set status = 'in_progress', started_at = now(), assigned_to = coalesce(assigned_to, $2), version = version + 1, updated_at = now() where id = $1`, [id, userId]);
  });
}
export async function rescheduleVisit(id: string, version: number, date: string): Promise<void> {
  const to = skipFriday(date);
  if (to < todayRiyadh()) throw new HttpError(400, "الموعد الجديد في الماضي");
  await withTx(async (c) => {
    await lockVisit(c, id, "scheduled", version);
    await c.query(`update pm_visits set scheduled_date = $2, version = version + 1, updated_at = now() where id = $1`, [id, to]);
  });
}
export async function assignVisit(id: string, version: number, assignedTo: string | null): Promise<void> {
  await withTx(async (c) => {
    await lockVisit(c, id, "scheduled", version);
    await checkTechnician(assignedTo, c);
    await c.query(`update pm_visits set assigned_to = $2, version = version + 1, updated_at = now() where id = $1`, [id, assignedTo]);
  });
}

/** يكتب نتائج البنود (كلها من هذه الزيارة) والملاحظات. الملاحظة لا تبقى إلا مع «خلل» */
async function writeResults(c: Queryable, id: string, items: { id: string; result: string; note: string }[], notes: string) {
  const ids = new Set(items.map((i) => i.id));
  const r = await c.query(
    `update pm_visit_items i set result = x.result, note = case when x.result = 'fail' then x.note else '' end
       from jsonb_to_recordset($2::jsonb) as x(id uuid, result text, note text) where i.id = x.id and i.visit_id = $1`, [id, JSON.stringify(items)]);
  if (ids.size !== items.length || r.rowCount !== items.length) throw new HttpError(400, "قائمة الفحص لا تطابق بنود الزيارة. حدّث الصفحة.");
  await c.query(`update pm_visits set notes = $2, version = version + 1, updated_at = now() where id = $1`, [id, notes]);
}
/** حفظ مؤقت (يجوز ناقصاً). يعيد الإصدار الجديد */
export async function saveResults(id: string, raw: PmResults): Promise<number> {
  const i = pmResultsSchema.parse(raw);
  return withTx(async (c) => {
    const v = await lockVisit(c, id, "in_progress", i.version);
    await writeResults(c, id, i.items, i.notes);
    return v.version + 1;
  });
}

/**
 * الإنهاء مع توقيع العميل في طلب واحد: ما وُقّع عليه هو ما حُفظ، والزيارة لا تُعدَّل بعده.
 * الشروط: كل بند مفحوص، وكل خلل بملاحظة وصورة، واسم الموقّع وتوقيعه أو سبب تعذّر التوقيع.
 */
export async function completeVisit(id: string, raw: unknown, signature: Buffer | null, user: { id: string; displayName: string }): Promise<{ failed: number }> {
  const i = pmCompleteSchema.parse(raw);
  if (signature) {
    if (!i.signoffName) throw new HttpError(400, "اكتب اسم الموقّع");
    if (signature.length > MAX_SIGNATURE_BYTES || !isPhotoFile("image/png", signature)) throw new HttpError(400, "صورة التوقيع غير صالحة");
  } else if (!i.absentReason) throw new HttpError(400, "توقيع العميل مطلوب، أو اكتب سبب تعذّر التوقيع");
  // فحص مبدئي قبل الرفع، ثم يُعاد داخل المعاملة نفسها بعد الكتابة
  await withTx((c) => lockVisit(c, id, "in_progress", i.version));
  const file = signature ? await storeNew("pm-signatures", "image/png", signature) : null;
  try {
    return await withTx(async (c) => {
      await lockVisit(c, id, "in_progress", i.version);
      await writeResults(c, id, i.items, i.notes);
      const items = (await c.query(
        `select i.label, i.result, i.note, (select count(*)::int from pm_visit_attachments a where a.item_id = i.id) as n from pm_visit_items i where i.visit_id = $1 order by i.position`, [id])).rows;
      const problem = completionProblem(items.map((x) => ({ label: x.label, result: x.result, note: x.note, photos: Array.from({ length: x.n }, () => ({ id: "" })) })));
      if (problem) throw new HttpError(400, problem);
      if (file) {
        await c.query(`insert into pm_visit_attachments (visit_id, kind, mime, size, storage_key, sha256, created_by) values ($1, 'signature', 'image/png', $2, $3, $4, $5)`,
          [id, file.size, file.key, file.sha256, user.id]);
        await claimStored(c, file.key);
      }
      await c.query(
        `update pm_visits set status = 'completed', completed_at = now(), completed_by = $2, technician_name = $3, signoff_name = $4, signoff_absent_reason = $5, updated_at = now() where id = $1`,
        [id, user.id, user.displayName, file ? i.signoffName : "", file ? "" : i.absentReason]);
      return { failed: items.filter((x) => x.result === "fail").length };
    });
  } catch (e) { if (file) await discardStored(file.key); throw e; }
}

/* ---------------- الصور ---------------- */
export async function addItemPhoto(id: string, itemId: string, mime: string, data: Buffer, userId: string): Promise<string> {
  if (data.length > MAX_PM_PHOTO_BYTES) throw new HttpError(400, "حجم الصورة أكبر من 3 ميجابايت");
  if (!isPhotoFile(mime, data)) throw new HttpError(400, "الملف ليس صورة JPG أو PNG أو WebP صالحة");
  const check = async (c: Queryable) => {
    await lockVisit(c, id, "in_progress");
    if (!UUID.test(itemId) || !(await c.query(`select 1 from pm_visit_items where id = $1 and visit_id = $2`, [itemId, id])).rowCount) throw new HttpError(404, "بند الفحص غير موجود");
    if ((await c.query(`select count(*)::int as n from pm_visit_attachments where item_id = $1`, [itemId])).rows[0].n >= MAX_ITEM_PHOTOS)
      throw new HttpError(400, `الحد الأقصى ${MAX_ITEM_PHOTOS} صور لكل بند`);
  };
  await withTx(check);
  const f = await storeNew("pm-photos", mime, data);
  try {
    return await withTx(async (c) => {
      await check(c);
      const r = await c.query(`insert into pm_visit_attachments (visit_id, item_id, kind, mime, size, storage_key, sha256, created_by) values ($1, $2, 'photo', $3, $4, $5, $6, $7) returning id`,
        [id, itemId, mime, f.size, f.key, f.sha256, userId]);
      await claimStored(c, f.key);
      return r.rows[0].id as string;
    });
  } catch (e) { await discardStored(f.key); throw e; }
}
export async function getAttachment(id: string): Promise<{ mime: string; data: Buffer } | null> {
  if (!UUID.test(id)) return null;
  const r = (await db.query(`select mime, storage_key from pm_visit_attachments where id = $1`, [id])).rows[0];
  const f = r ? await storage.get(r.storage_key) : null;
  return f ? { mime: r.mime, data: f.data } : null;
}
/** يحذف صورة بند ما دامت الزيارة جارية (التوقيع وصور المكتملة سجل لا يُحذف) */
export async function deleteItemPhoto(id: string): Promise<void> {
  if (!UUID.test(id)) throw new HttpError(404, "الصورة غير موجودة");
  await withTx(async (c) => {
    const a = (await c.query(`select visit_id from pm_visit_attachments where id = $1 and kind = 'photo'`, [id])).rows[0];
    if (!a) throw new HttpError(404, "الصورة غير موجودة");
    await lockVisit(c, a.visit_id, "in_progress");
    await c.query(`delete from pm_visit_attachments where id = $1`, [id]);
  });
  await afterCommitSweep();
}
