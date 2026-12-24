import { pool } from "./db";
import { BUILDING_DISPLAY, ELEVATOR_ORDER } from "./assets";
import { HttpError } from "./errors";
import { can, type SessionUser } from "./permissions";
import type { VisitStatus } from "./visit-types";
import type { TicketPriority, TicketStatus } from "./tickets";
import type { QuoteStatus } from "./tracking-labels";

/**
 * تفاصيل مصعد في سياق عقده (نافذة المصعد في صفحة العقد): بياناته وملاحظاته، وزيارات العقد بنتيجة هذا المصعد،
 * وبلاغاته، وعروض الأسعار الصادرة من بلاغاته. كل قسم لمن يملك صلاحيته فقط (null = لا صلاحية).
 * نتيجة المصعد في الزيارة: بندها ذو elevatorId المصعد نفسه (ترحيل 059)، فلا تنتقل إلى غيره إن تغيّر الربط أو الترتيب.
 * الزيارات القديمة غير المحوَّلة (بلا elevator_ids) وحدها تُقرأ بالموضع بين مصاعد العقد الحالية (ELEVATOR_ORDER).
 */
export type ElevatorVisit = { id: string; date: string; status: VisitStatus; issues: number | null };
export type ElevatorTicket = { id: string; number: number; status: TicketStatus; priority: TicketPriority; description: string; createdAt: string };
export type ElevatorQuote = { docId: string; serial: string | null; status: QuoteStatus; total: number; date: string; ticketNumber: number };
export type ElevatorDetails = {
  id: string; serial: string; name: string; type: string; floors: number | null; notes: string; buildingName: string; buildingAddress: string;
  visits: ElevatorVisit[] | null; tickets: ElevatorTicket[] | null; quotes: ElevatorQuote[] | null;
};

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const day = (d: unknown) => (d ? new Date(d as string).toISOString().slice(0, 10) : "");

export async function elevatorDetails(elevatorId: string, rootId: string, me: SessionUser): Promise<ElevatorDetails> {
  if (!isUuid(elevatorId) || !isUuid(rootId)) throw new HttpError(404, "المصعد غير موجود");
  // المصعد ضمن مصاعد العقد، ورقمه ترتيبه بينها
  const { rows: list } = await pool.query(
    `select e.id, e.serial_number, e.name_or_number, e.type, e.floors, e.notes, ${BUILDING_DISPLAY} as b_name, b.address as b_address
       from contract_elevators_link l join elevators e on e.id = l.elevator_id join buildings b on b.id = e.building_id
      where l.contract_root_id = $1 order by ${ELEVATOR_ORDER}`, [rootId]);
  const index = list.findIndex((r) => r.id === elevatorId);
  if (index < 0) throw new HttpError(404, "المصعد غير مشمول بهذا العقد");
  const e = list[index], number = index + 1;

  const [visits, tickets] = await Promise.all([
    can(me, "visits.view")
      ? pool.query(`select id, scheduled_date, status, checklist, elevator_ids from monthly_visits where contract_root_id = $1 order by scheduled_date desc limit 24`, [rootId])
      : null,
    can(me, "tickets.view") || can(me, "quotes.view")
      ? pool.query(`select id, number, status, priority, description, created_at, quote_root_id from tickets where elevator_id = $1 order by created_at desc limit 50`, [elevatorId])
      : null,
  ]);

  let quotes: ElevatorQuote[] | null = null;
  if (can(me, "quotes.view") && tickets) {
    const roots = tickets.rows.filter((t) => t.quote_root_id);
    if (roots.length) {
      const { rows } = await pool.query(
        `select distinct on (d.root_id) d.root_id, d.id, d.serial_number, d.total, d.issue_date, coalesce(qt.status, 'prepared') as status
           from documents d left join quote_tracking qt on qt.root_id = d.root_id
          where d.root_id = any($1::uuid[]) order by d.root_id, (d.status = 'confirmed') desc, d.revision desc`, [roots.map((t) => t.quote_root_id)]);
      quotes = rows.map((r) => ({
        docId: r.id, serial: r.serial_number, status: r.status, total: Number(r.total), date: day(r.issue_date),
        ticketNumber: roots.find((t) => t.quote_root_id === r.root_id)?.number ?? 0,
      }));
    } else quotes = [];
  }

  return {
    id: e.id, serial: e.serial_number, name: e.name_or_number, type: e.type ?? "", floors: e.floors, notes: e.notes ?? "", buildingName: e.b_name, buildingAddress: e.b_address ?? "",
    // زيارة بلقطة مصاعد لا تشمل هذا المصعد (قبل ربطه) ليست من سجله
    visits: visits ? visits.rows.filter((v) => !(v.elevator_ids as string[] | null)?.length || (v.elevator_ids as string[]).includes(elevatorId)).map((v) => {
      // نتيجة هذا المصعد في قائمة فحص الزيارة: عدد البنود ذات الملاحظة (null = لم يُفحص بعد أو لا قائمة له)
      const list = v.checklist as { number: number; elevatorId?: string; checks: { state: string }[] }[];
      const own = (v.elevator_ids as string[] | null)?.length
        ? list.find((c) => c.elevatorId === elevatorId)          // الزيارة بلقطة مصاعدها: بالمعرّف فقط
        : list.find((c) => c.number === number);                 // زيارة قديمة: بالموضع
      return { id: v.id, date: day(v.scheduled_date), status: v.status, issues: own ? own.checks.filter((c) => c.state === "issue").length : null };
    }) : null,
    tickets: can(me, "tickets.view") && tickets ? tickets.rows.map((t) => ({
      id: t.id, number: t.number, status: t.status, priority: t.priority, description: t.description, createdAt: new Date(t.created_at).toISOString(),
    })) : null,
    quotes,
  };
}

/** ملاحظات المصعد الداخلية (حتى 4000 حرف) */
export async function setElevatorNotes(id: string, notes: string): Promise<void> {
  if (!isUuid(id)) throw new HttpError(404, "المصعد غير موجود");
  const text = notes.slice(0, 4000);
  const r = await pool.query(`update elevators set notes = $2 where id = $1`, [id, text]);
  if (!r.rowCount) throw new HttpError(404, "المصعد غير موجود (ربما حُذف)");
}
