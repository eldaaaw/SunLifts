import { db, withTx, type Queryable } from "./db";
import { HttpError } from "./errors";
import { todayRiyadh } from "./dates";
import { notifier, sendSmsToAll } from "./notify";
import { forEachTenant } from "./tenants";
import { notifyUser } from "./user-notifications";
import { RENEWAL_STAGES, STAGE_LABEL, stageOf, type RenewalAction, type RenewalOptions, type RenewalRow, type RenewalStage } from "./renewal-types";

/**
 * قائمة تجديد العقود وتذكيراتها (ترحيل 010).
 *  - تدخلها العقود المعتمدة الفعّالة التي تنتهي خلال 90 يوماً أو انتهت، ما لم تُجدَّد بعقد معتمد غير ملغى.
 *  - التذكير لفريق المنشأة لا للعميل: ملخص واحد لكل تشغيل (إشعار داخل النظام، ورسالة SMS إن ضُبط NOTIFY_DRIVER)،
 *    فأول تشغيل على مئات العقود لا يرسل مئات الرسائل.
 *  - contract_reminder_logs يمنع التكرار: مرة لكل (عقد، نهاية، مرحلة). عقد ظهر أول مرة وبقي له 45 يوماً: تذكير الـ60 وحده.
 */
const UUID = /^[0-9a-f-]{36}$/i;
export const MAX_SMS_ATTEMPTS = 3;

/** عقد تجديد قائم للعقد root: معتمد غير ملغى، أو مسودة لم تُعتمد (الملغى لا يمنع تجديداً آخر) */
export const LIVE_RENEWAL = (root: string) => `select r.id, bool_or(x.status = 'confirmed') as confirmed,
    (array_agg(x.id order by (x.status = 'confirmed') desc, x.revision desc))[1] as doc_id
  from documents r join documents x on x.root_id = r.id left join contract_tracking rt on rt.root_id = r.id
 where r.renewal_of_contract_id = ${root} and r.id = r.root_id
 group by r.id, rt.state
having not (bool_or(x.status = 'confirmed') and coalesce(rt.state, 'active') = 'cancelled')
 order by 2 desc limit 1`;

// $1 = اليوم
const QUEUE = `select d.root_id, d.id as doc_id, d.serial_number, d.internal_name, d.project_location, d.subtotal, c.name as client_name, c.phone as client_phone,
         e.end_on, e.end_on - $1::date as days_left, lr.doc_id as draft_id, coalesce(dec.kind = 'declined', false) as declined, nt.note as last_note, nt.created_at as last_note_at
    from (select distinct on (root_id) * from documents where doc_type = 'contract' and status = 'confirmed' order by root_id, revision desc) d
    join tenants tn on tn.id = d.tenant_id and tn.status = 'active'
    join clients c on c.id = d.client_id
    left join contract_tracking t on t.root_id = d.root_id
    cross join lateral (select contract_end_on(d.meta, d.issue_date) as end_on) e
    left join lateral (${LIVE_RENEWAL("d.root_id")}) lr on true
    left join lateral (select kind from contract_renewal_events where contract_root_id = d.root_id and end_date = e.end_on and kind in ('declined', 'reopened')
                        order by created_at desc limit 1) dec on true
    left join lateral (select note, created_at from contract_renewal_events where contract_root_id = d.root_id and kind in ('note', 'declined') order by created_at desc limit 1) nt on true
   where coalesce(t.state, 'active') = 'active' and e.end_on <= $1::date + 90 and not coalesce(lr.confirmed, false)`;

export async function renewalQueue(today = todayRiyadh(), q: Queryable = db): Promise<RenewalRow[]> {
  const { rows } = await q.query(`${QUEUE} order by e.end_on, d.serial_number`, [today]);
  return rows.map((r) => ({
    rootId: r.root_id, docId: r.doc_id, serial: r.serial_number ?? "", clientName: r.client_name, clientPhone: r.client_phone ?? "",
    location: r.project_location ?? "", internalName: r.internal_name ?? "", valueNet: Number(r.subtotal), endDate: r.end_on, daysLeft: r.days_left, stage: stageOf(r.days_left)!,
    draftId: r.draft_id, declined: r.declined, lastNote: r.last_note ?? "", lastNoteAt: r.last_note_at ? new Date(r.last_note_at).toISOString() : null,
  }));
}

/* ---------------- متابعة التجديد ---------------- */
export async function recordRenewalAction(rootId: string, a: RenewalAction, userId: string): Promise<void> {
  if (!UUID.test(rootId)) throw new HttpError(404, "العقد غير موجود");
  const d = (await db.query(
    `select contract_end_on(meta, issue_date) as end_on from documents where root_id = $1 and doc_type = 'contract' and status = 'confirmed' order by revision desc limit 1`, [rootId])).rows[0];
  if (!d) throw new HttpError(404, "العقد غير موجود أو لم يُعتمد");
  await db.query(`insert into contract_renewal_events (contract_root_id, end_date, kind, note, created_by) values ($1, $2, $3, $4, $5)`,
    [rootId, d.end_on, { note: "note", decline: "declined", reopen: "reopened" }[a.action], a.action === "reopen" ? "" : a.note, userId]);
}

/* ---------------- خيارات التجديد ---------------- */
export async function renewalOptions(docId: string, canCopySchedules = true): Promise<RenewalOptions> {
  if (!UUID.test(docId)) throw new HttpError(404, "العقد غير موجود");
  const d = (await db.query(`select d.root_id, coalesce(t.requires_periodic_visits, true) as periodic from documents d left join contract_tracking t on t.root_id = d.root_id
                              where d.id = $1 and d.doc_type = 'contract'`, [docId])).rows[0];
  if (!d) throw new HttpError(404, "العقد غير موجود");
  const [live, own, site] = await Promise.all([
    db.query(LIVE_RENEWAL("$1::uuid"), [d.root_id]),
    db.query(`select s.id, s.title, s.frequency, coalesce(nullif(u.display_name, ''), u.username, '') as tech from pm_schedules s left join users u on u.id = s.assigned_to
               where s.contract_root_id = $1 and s.active order by s.title`, [d.root_id]),
    db.query(`select distinct s.id, s.title from pm_schedules s join contract_elevators_link l on l.contract_root_id = $1 join elevators e on e.id = l.elevator_id
               where s.active and s.frequency = 'monthly' and (s.elevator_id = e.id or s.building_id = e.building_id) order by s.title`, [d.root_id]),
  ]);
  return {
    existingId: live.rows[0]?.doc_id ?? null,
    schedules: own.rows.map((s) => ({ id: s.id, title: s.title, frequency: s.frequency, assignedName: s.tech, overlaps: d.periodic && s.frequency === "monthly" })),
    siteOverlaps: d.periodic ? site.rows.map((s) => ({ id: s.id, title: s.title })) : [],
    canCopySchedules,
  };
}

/* ---------------- التذكيرات ---------------- */
type Due = { serial: string; clientName: string; stage: RenewalStage };
const RECIPIENTS = `select u.id, u.phone from users u join roles r on r.id = u.role_id where u.active and (r.is_admin or 'contracts.create' = any(r.permissions)) order by u.id`;
const countPhrase = (n: number) => (n === 1 ? "عقد" : n === 2 ? "عقدان" : n <= 10 ? `${n} عقود` : `${n} عقداً`);
/** «3 عقود للتجديد: منتهية 2، حتى 30 يوماً 1»، ومعه رقم العقد وعميله إن كان واحداً */
export function digestText(due: Due[]): string {
  const parts = RENEWAL_STAGES.map((s) => [s, due.filter((d) => d.stage === s).length] as const).filter(([, n]) => n);
  const one = due.length === 1 ? ` (${due[0].serial} · ${due[0].clientName})` : "";
  return `${countPhrase(due.length)} للتجديد${one}: ${parts.map(([s, n]) => `${STAGE_LABEL[s]}${due.length > 1 ? ` ${n}` : ""}`).join("، ")}`;
}

/** يكتشف العقود التي بلغت مرحلة جديدة، ويسجّلها ويُشعر الفريق في معاملة واحدة. يعيد عددها */
export async function queueRenewalReminders(today = todayRiyadh()): Promise<number> {
  return withTx(async (c) => {
    const rows = (await renewalQueue(today, c)).filter((r) => !r.declined);
    if (!rows.length) return 0;
    const fresh = (await c.query(
      `insert into contract_reminder_logs (contract_root_id, end_date, stage, sms_status)
       select * from (select unnest($1::uuid[]), unnest($2::date[]), unnest($3::text[]), $4::text) x
       on conflict on constraint contract_reminder_logs_once do nothing returning contract_root_id`,
      [rows.map((r) => r.rootId), rows.map((r) => r.endDate), rows.map((r) => r.stage), notifier() ? "pending" : "none"])).rows.map((r) => r.contract_root_id as string);
    if (!fresh.length) return 0;
    const title = digestText(rows.filter((r) => fresh.includes(r.rootId)));
    for (const u of (await c.query(RECIPIENTS)).rows) await notifyUser({ userId: u.id, kind: "contract.renewal", title, href: "/contracts?renewals=all" }, c);
    return fresh.length;
  });
}

/**
 * يرسل ملخص SMS لما سُجِّل ولم يُرسل. الصفوف تُحجز («sending») وتُلتزم قبل الإرسال: مهمتان متزامنتان لا ترسلان مرتين،
 * وانقطاع أثناء الإرسال لا يكرره. الفشل المؤكد يُعاد في التشغيل التالي حتى MAX_SMS_ATTEMPTS.
 */
export async function deliverRenewalSms(): Promise<number> {
  if (!notifier()) return 0;
  const { rows } = await db.query(
    `update contract_reminder_logs l set sms_status = 'sending', sms_attempts = sms_attempts + 1, sms_at = now()
      where l.id in (select id from contract_reminder_logs where sms_status = 'pending' or (sms_status = 'failed' and sms_attempts < ${MAX_SMS_ATTEMPTS}) for update skip locked)
      returning l.id, l.stage, (select d.serial_number from documents d where d.root_id = l.contract_root_id and d.status = 'confirmed' order by d.revision desc limit 1) as serial,
                (select c.name from documents d join clients c on c.id = d.client_id where d.id = l.contract_root_id) as client`);
  if (!rows.length) return 0;
  const phones = (await db.query(RECIPIENTS)).rows.map((u) => u.phone as string);
  const { sent, failed } = await sendSmsToAll(phones, digestText(rows.map((r) => ({ serial: r.serial ?? "", clientName: r.client, stage: r.stage }))));
  // وصل لأحدهم => لا يُعاد (وإلا تكرر عند من وصله)؛ لا أرقام مسجلة => لا شيء يُرسل
  await db.query(`update contract_reminder_logs set sms_status = $2 where id = any($1::uuid[])`, [rows.map((r) => r.id), sent ? "sent" : failed ? "failed" : "none"]);
  return sent;
}

/** المهمة الدورية: كل منشأة نشطة في سياقها (الموقوفة تُتخطى). تعذّر منشأة لا يوقف غيرها */
export async function runRenewalJob(today = todayRiyadh()): Promise<{ tenantId: string; queued: number; sms: number; error?: string }[]> {
  const out = await forEachTenant(async (tenantId) => {
    try { return { tenantId, queued: await queueRenewalReminders(today), sms: await deliverRenewalSms() }; }
    catch (e) { return { tenantId, queued: 0, sms: 0, error: (e as Error).message }; }
  });
  return out.map((x) => x.result);
}
