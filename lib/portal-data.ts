import { db, withTx } from "./db";
import { BUILDING_DISPLAY, elevatorContract, ELEVATOR_ORDER } from "./assets";
import { openStatement, type ClientStatement } from "./aging";
import { HttpError } from "./errors";
import { getAttachment, OPEN, VISIT } from "./pm";
import { notifyUser } from "./user-notifications";
import type { PortalBreakdownInput, PortalBuilding, PortalMe, PortalTicket, PortalVisitDetail, PortalVisitRow } from "./portal-types";

/**
 * ما تعرضه البوابة. كل استعلام يمر بإحدى دوال ترحيل 011 (portal_building_ids، portal_pm_access، portal_document_visible):
 * لا منح => لا صفوف. ما هو خارج المنح يُرد 404 كغير الموجود. لا تصل إلى المتصفح أسماء داخلية ولا ملاحظات الجداول
 * والتجديد والتحصيل ولا التكليف ولا تكاليف.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LIMIT = 200;
const isoOf = (d: Date | null) => d?.toISOString() ?? null;

/* ---------------- المباني ---------------- */
export async function portalBuildings(me: PortalMe): Promise<PortalBuilding[]> {
  const [b, e, visits] = await Promise.all([
    db.query(`select b.id, ${BUILDING_DISPLAY} as name, b.address,
                     (select count(*)::int from tickets t join elevators x on x.id = t.elevator_id where x.building_id = b.id and t.client_id = b.client_id and t.status <> 'resolved') as open
                from buildings b where b.id in (select portal_building_ids($1)) order by b.name, b.label`, [me.id]),
    db.query(`select e.id, e.building_id, e.name_or_number as name, e.serial_number as serial from elevators e where e.building_id in (select portal_building_ids($1)) order by ${ELEVATOR_ORDER}`, [me.id]),
    // أقدم زيارة مفتوحة لكل مبنى (قد تكون فات موعدها): من جدول المبنى أو أحد مصاعده أو عقد يشملها
    db.query(`select x.building_id, min(v.scheduled_date) as next from (${VISIT} where ${OPEN} and cl.id = $2) v
                join lateral (select v.building_id where v.building_id is not null
                              union select te.building_id from elevators te where te.id = v.elevator_id
                              union select ce.building_id from contract_elevators_link l join elevators ce on ce.id = l.elevator_id where l.contract_root_id = v.contract_root_id) x on true
               where x.building_id in (select portal_building_ids($1)) group by 1`, [me.id, me.clientId]),
  ]);
  const next = new Map(visits.rows.map((r) => [r.building_id as string, r.next as string]));
  return b.rows.map((r) => ({
    id: r.id, name: r.name, address: r.address, openTickets: r.open, nextVisit: next.get(r.id) ?? null,
    elevators: e.rows.filter((x) => x.building_id === r.id).map((x) => ({ id: x.id, name: x.name, serial: x.serial })),
  }));
}

/* ---------------- الصيانة الوقائية ---------------- */
// الخلل المعروض: بنود مبانيه وحدها، وبعد اكتمال الزيارة
const SCOPED = (where: string) => `select v.*, (case when v.status = 'completed' then (select count(*)::int from pm_visit_items i where i.visit_id = v.id and i.result = 'fail' and pm_item_building(i.id) in (select portal_building_ids($1))) else 0 end) as own_failed
  from (select v.*, portal_pm_access($1, v.id) as access from (${VISIT} where cl.id = $2 and ${where}) v) v where v.access is not null`;
// موقع الزيارة قد يذكر مباني غير ممنوحة، فلا يُعرض إلا لمن مُنحت له كلها
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const visitRow = (r: any): PortalVisitRow => ({ id: r.id, title: r.title, siteName: r.access === "full" ? r.site_name : "زيارة تشمل عدة مبانٍ", date: r.scheduled_date, status: r.status, completedAt: isoOf(r.completed_at), failed: r.own_failed });

export async function portalVisits(me: PortalMe): Promise<{ upcoming: PortalVisitRow[]; done: PortalVisitRow[] }> {
  const [a, b] = await Promise.all([
    db.query(`${SCOPED(OPEN)} order by v.scheduled_date limit ${LIMIT}`, [me.id, me.clientId]),
    db.query(`${SCOPED("v.status = 'completed'")} order by v.completed_at desc limit ${LIMIT}`, [me.id, me.clientId]),
  ]);
  return { upcoming: a.rows.map(visitRow), done: b.rows.map(visitRow) };
}
export async function portalVisit(me: PortalMe, id: string): Promise<PortalVisitDetail> {
  const v = UUID.test(id) ? (await db.query(SCOPED("v.id = $3"), [me.id, me.clientId, id])).rows[0] : null;
  if (!v || (v.status === "scheduled" && !v.live)) throw new HttpError(404, "الزيارة غير موجودة");
  const done = v.status === "completed", full = done && v.access === "full";       // ما لم يكتمل بلا نتائج
  const [items, files] = done ? await Promise.all([
    db.query(`select i.id, i.elevator_label, i.label, i.result, i.note from pm_visit_items i where i.visit_id = $2 and pm_item_building(i.id) in (select portal_building_ids($1)) order by i.position`, [me.id, id]),
    db.query(`select id, item_id, kind from pm_visit_attachments where visit_id = $1 order by created_at, id`, [id]),
  ]) : [{ rows: [] }, { rows: [] }];
  return {
    ...visitRow(v), full, technicianName: done ? v.technician_name : "", notes: full ? v.notes : "", signoffName: full ? v.signoff_name : "",
    signatureId: full ? files.rows.find((f) => f.kind === "signature")?.id ?? null : null,
    items: items.rows.map((i) => ({ id: i.id, elevatorLabel: i.elevator_label, label: i.label, result: i.result, note: i.note, photos: files.rows.filter((f) => f.item_id === i.id).map((f) => f.id) })),
  };
}
/** صورة بند من مبنى ممنوح، أو توقيع زيارة كل مبانيها ممنوحة؛ والزيارة مكتملة */
export async function portalAttachment(me: PortalMe, id: string): Promise<{ mime: string; data: Buffer }> {
  const ok = UUID.test(id) && (await db.query(
    `select 1 from pm_visit_attachments a join pm_visits v on v.id = a.visit_id
      where a.id = $2 and v.status = 'completed'
        and case when a.item_id is not null then pm_item_building(a.item_id) in (select portal_building_ids($1)) else portal_pm_access($1, v.id) = 'full' end`, [me.id, id])).rowCount;
  const f = ok ? await getAttachment(id) : null;
  if (!f) throw new HttpError(404, "الملف غير موجود");
  return f;
}
/** التقرير يحوي كل بنود الزيارة، فلا يُحمَّل إلا إن كانت كل مبانيها ممنوحة */
export async function portalReportVisit(me: PortalMe, id: string): Promise<PortalVisitDetail> {
  const v = await portalVisit(me, id);
  if (!v.full) throw new HttpError(404, "التقرير غير متاح");
  return v;
}

/* ---------------- المستحقات ---------------- */
export async function portalStatement(me: PortalMe): Promise<ClientStatement> {
  // تُقرأ الصلاحية من القاعدة لا من الجلسة المحمَّلة: كل مستدعٍ محمي ولو نسي فحصها
  if (!(await db.query(`select 1 from portal_users where id = $1 and active and can_view_finance`, [me.id])).rowCount) throw new HttpError(403, "المستحقات غير متاحة في حسابك");
  return openStatement(me.clientId, me.id);
}

/* ---------------- الأعطال ---------------- */
// الأهمية كما سُجّلت أول مرة: إعادة تقديرها عند التوزيع قرار داخلي لا يُعرض للعميل
const REPORTED_PRIORITY = `coalesce((select x.from_value from ticket_dispatch_events x where x.ticket_id = t.id and x.kind = 'priority' order by x.created_at, x.id limit 1), t.priority) as priority`;
/** بلاغات عميله وحده: مبنى انتقل إليه لا يحمل معه بلاغات المالك السابق */
export async function portalTickets(me: PortalMe): Promise<PortalTicket[]> {
  return (await db.query(
    `select t.id, t.number, t.status, ${REPORTED_PRIORITY}, t.created_at, t.completed_at, case when t.portal_user_id is not null then t.description end as description,
            e.name_or_number as elevator, ${BUILDING_DISPLAY} as building
       from tickets t join elevators e on e.id = t.elevator_id join buildings b on b.id = e.building_id
      where b.id in (select portal_building_ids($1)) and t.client_id = $2 order by (t.status = 'resolved'), t.created_at desc limit ${LIMIT}`, [me.id, me.clientId])).rows.map((r) => ({
    id: r.id, number: r.number, status: r.status, priority: r.priority, elevator: r.elevator, building: r.building, createdAt: r.created_at.toISOString(), completedAt: isoOf(r.completed_at), description: r.description,
  }));
}
export const MAX_REPORTS_PER_HOUR = 10;
/** بلاغ عطل لمصعد من مبانيه: يدخل لوحة البلاغات كغيره، ويُشعر من يتابعها. الضغط المكرر (النص نفسه خلال 10 دقائق) يعيد البلاغ نفسه */
export async function createBreakdown(me: PortalMe, i: PortalBreakdownInput): Promise<{ id: string; number: number; existing: boolean }> {
  const contract = await elevatorContract(i.elevatorId);
  return withTx(async (c) => {
    await c.query(`select 1 from portal_users where id = $1 for update`, [me.id]);          // طلبان متزامنان يُحسبان بالتتابع
    const e = (await c.query(`select e.name_or_number, ${BUILDING_DISPLAY} as building from elevators e join buildings b on b.id = e.building_id
                               where e.id = $2 and b.id in (select portal_building_ids($1))`, [me.id, i.elevatorId])).rows[0];
    if (!e) throw new HttpError(404, "المصعد غير موجود في مبانيك");
    const same = (await c.query(`select id, number from tickets where portal_user_id = $1 and elevator_id = $2 and description = $3 and status <> 'resolved' and created_at > now() - interval '10 minutes' limit 1`,
      [me.id, i.elevatorId, i.description])).rows[0];
    if (same) return { id: same.id, number: same.number, existing: true };
    if ((await c.query(`select count(*)::int as n from tickets where portal_user_id = $1 and created_at > now() - interval '1 hour'`, [me.id])).rows[0].n >= MAX_REPORTS_PER_HOUR)
      throw new HttpError(429, "سجّلت بلاغات كثيرة خلال ساعة. اتصل بشركة الصيانة مباشرة.");
    const t = (await c.query(
      `insert into tickets (client_id, client, location, description, priority, receiver, reporter_phone, history, elevator_id, contract_root_id, portal_user_id)
       values ($1, $2, $3, $4, $5, 'بوابة العملاء', $6, jsonb_build_object('open', $7::text), $8, $9, $10) returning id, number`,
      [me.clientId, me.clientName, `${e.building} — ${e.name_or_number}`.slice(0, 300), i.description, i.priority, me.phone, new Date().toISOString(), i.elevatorId, contract, me.id])).rows[0];
    for (const u of (await c.query(`select u.id from users u join roles r on r.id = u.role_id where u.active and (r.is_admin or 'tickets.view' = any(r.permissions))`)).rows)
      await notifyUser({ userId: u.id, kind: "ticket.portal", refId: t.id, title: `بلاغ من البوابة #${t.number}: ${me.clientName} · ${e.building}`, href: `/tickets?ticket=${t.id}` }, c);
    return { id: t.id, number: t.number, existing: false };
  });
}
