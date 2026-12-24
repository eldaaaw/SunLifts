import { pool, withTx } from "./db";
import { HttpError } from "./errors";
import { moveTicket, TICKET_PRIORITIES, TICKET_STATUSES, type Ticket, type TicketPriority, type TicketReceiver, type TicketStatus } from "./tickets";
import { elevatorContract } from "./assets";

/** البلاغات من قاعدة البيانات (db/migrations/019_tickets.sql). منطق المراحل نفسه في lib/tickets.ts (moveTicket) */

type Row = {
  id: string; number: number; client_id: string | null; client: string; location: string; description: string; priority: TicketPriority;
  receiver: string; receiver_user_id: string | null; reporter_phone: string; status: TicketStatus; history: Ticket["history"]; completed_at: Date | null; reopen_count: number; created_at: Date;
  assigned_team_id: string | null; team_name: string | null; assigned_contact_id: string | null; freelancer_name: string | null; freelancer_reason: string; assigned_at: Date | null;
  elevator_id: string | null; contract_root_id: string | null; contract_doc: string | null; contract_serial: string | null;
  quote_root_id: string | null; quote_doc: string | null; quote_serial: string | null;
};
// الوثيقة الحالية لسلسلة (المعتمدة أولاً): معرّفها للرابط ورقمها
const cur = (root: string, col: "id" | "serial_number") =>
  `(select ${col} from documents x where x.root_id = ${root} order by (x.status = 'confirmed') desc, x.revision desc limit 1)`;
// المستلم: اسم المستخدم المرتبط الآن (تسري إعادة تسميته)، وإلا لقطة الاسم المحفوظة
const COLS = `id, number, client_id, client, location, description, priority,
  coalesce((select coalesce(nullif(u.display_name, ''), u.username) from users u where u.id = receiver_user_id), receiver) as receiver, receiver_user_id, reporter_phone, status, history, completed_at, reopen_count, created_at,
  assigned_team_id, (select w.name from work_teams w where w.id = assigned_team_id) as team_name,
  assigned_contact_id, (select e.name from external_contacts e where e.id = assigned_contact_id) as freelancer_name, freelancer_reason, assigned_at,
  elevator_id, contract_root_id, ${cur("contract_root_id", "id")} as contract_doc, ${cur("contract_root_id", "serial_number")} as contract_serial,
  quote_root_id, ${cur("quote_root_id", "id")} as quote_doc, ${cur("quote_root_id", "serial_number")} as quote_serial`;

const toTicket = (r: Row): Ticket => ({
  id: r.id, number: r.number, createdAt: r.created_at.toISOString(), client: r.client, location: r.location, description: r.description,
  priority: r.priority, receiver: r.receiver, receiverUserId: r.receiver_user_id, reporterPhone: r.reporter_phone, status: r.status,
  completedAt: r.completed_at ? r.completed_at.toISOString() : undefined, reopenCount: r.reopen_count, history: r.history ?? {},
  assignment: r.assigned_team_id || r.assigned_contact_id ? {
    teamId: r.assigned_team_id, teamName: r.team_name ?? "", freelancerId: r.assigned_contact_id, freelancerName: r.freelancer_name ?? "",
    reason: r.assigned_contact_id ? r.freelancer_reason : "", at: r.assigned_at?.toISOString() ?? "",
  } : null,
  elevatorId: r.elevator_id,
  contract: r.contract_root_id && r.contract_doc ? { rootId: r.contract_root_id, docId: r.contract_doc, serial: r.contract_serial } : null,
  quote: r.quote_root_id && r.quote_doc ? { rootId: r.quote_root_id, docId: r.quote_doc, serial: r.quote_serial } : null,
});
const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

/** كل البلاغات، الأحدث أولاً (اللوحة تؤرشف المكتمل منذ 72 ساعة بنفسها) */
export async function listTickets(): Promise<Ticket[]> {
  return (await pool.query<Row>(`select ${COLS} from tickets order by created_at desc`)).rows.map(toTicket);
}
export async function openTickets(): Promise<Ticket[]> {
  return (await pool.query<Row>(`select ${COLS} from tickets where status <> 'resolved' order by created_at desc`)).rows.map(toTicket);
}
/** بلاغات عميل (لصفحة العقد): بمعرّفه إن رُبط، وإلا باسمه كما كُتب */
export async function clientTickets(clientId: string, name: string): Promise<Ticket[]> {
  return (await pool.query<Row>(`select ${COLS} from tickets where client_id = $1 or (client_id is null and btrim(client) = btrim($2)) order by created_at desc`, [isUuid(clientId) ? clientId : null, name])).rows.map(toTicket);
}
/** بلاغات سنة (للتقارير)، بتاريخ البلاغ في الرياض */
export async function yearTickets(year: number): Promise<Ticket[]> {
  return (await pool.query<Row>(`select ${COLS} from tickets where extract(year from (created_at at time zone 'Asia/Riyadh')) = $1 order by created_at desc`, [year])).rows.map(toTicket);
}

/**
 * المستلمون المؤهّلون: مستخدمون نشطون دورهم يتابع البلاغات (tickets.view) أو مدير.
 * (عند تعدد المستأجرين: يُضاف شرط مستأجر المستخدم هنا وفي RECEIVER_SQL)
 */
const RECEIVER_SQL = `select u.id, coalesce(nullif(u.display_name, ''), u.username) as name
  from users u join roles r on r.id = u.role_id where u.active and (r.is_admin or 'tickets.view' = any(r.permissions))`;
export async function receiverOptions(): Promise<TicketReceiver[]> {
  return (await pool.query<TicketReceiver>(`${RECEIVER_SQL} order by 2, u.created_at`)).rows.map((r) => ({ id: r.id, name: r.name }));
}

// المستلم يُرسَل معرّفاً فقط؛ اسمه (لقطة tickets.receiver) يكتبه الخادم من المستخدم
export type TicketInput = { clientId?: string | null; client: string; location: string; description: string; priority: TicketPriority; receiverUserId: string; reporterPhone: string;
  elevatorId?: string | null; contractRootId?: string | null };

export function checkTicketInput(v: Partial<Record<keyof TicketInput, unknown>>): TicketInput {
  const str = (x: unknown, max: number, label: string, required = false) => {
    const s = typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "";
    if (required && !s) throw new HttpError(400, `${label} مطلوب`);
    if (s.length > max) throw new HttpError(400, `${label} طويل جداً`);
    return s;
  };
  const description = typeof v.description === "string" ? v.description.trim() : "";
  if (!description) throw new HttpError(400, "وصف المشكلة مطلوب");
  if (description.length > 2000) throw new HttpError(400, "وصف المشكلة طويل جداً");
  if (!TICKET_PRIORITIES.includes(v.priority as TicketPriority)) throw new HttpError(400, "درجة الأهمية غير صالحة");
  const clientId = typeof v.clientId === "string" && isUuid(v.clientId) ? v.clientId : null;
  if (typeof v.receiverUserId !== "string" || !isUuid(v.receiverUserId)) throw new HttpError(400, "اختر مستلم البلاغ");
  return {
    clientId, client: str(v.client, 200, "اسم العميل", true), location: str(v.location, 300, "الموقع", true), description,
    priority: v.priority as TicketPriority, receiverUserId: v.receiverUserId, reporterPhone: str(v.reporterPhone, 30, "رقم المُبلغ"),
    elevatorId: typeof v.elevatorId === "string" && isUuid(v.elevatorId) ? v.elevatorId : null,
    contractRootId: typeof v.contractRootId === "string" && isUuid(v.contractRootId) ? v.contractRootId : null,
  };
}

/**
 * تسجيل بلاغ. المصعد المسجّل يجب أن يكون من مباني عميل البلاغ، وعقده يُشتق منه (أحدث عقد فعّال يشمله)؛
 * وعقد المصعد المشتق من مواقع العقود يجب أن يكون للعميل نفسه.
 */
export async function createTicket(input: TicketInput, by: string): Promise<Ticket> {
  const receiver = (await pool.query<TicketReceiver>(`${RECEIVER_SQL} and u.id = $1`, [input.receiverUserId])).rows[0];
  if (!receiver) throw new HttpError(400, "مستلم البلاغ غير صالح: اختر مستخدماً نشطاً يتابع البلاغات");
  let contract: string | null = null;
  if (input.elevatorId) {
    const owner = (await pool.query(`select b.client_id from elevators e join buildings b on b.id = e.building_id where e.id = $1`, [input.elevatorId])).rows[0];
    if (!owner || owner.client_id !== input.clientId) throw new HttpError(400, "المصعد ليس من مباني هذا العميل");
    contract = await elevatorContract(input.elevatorId);
  } else if (input.contractRootId && input.clientId) {
    const own = (await pool.query(`select 1 from documents where root_id = $1 and doc_type = 'contract' and client_id = $2 limit 1`, [input.contractRootId, input.clientId])).rows[0];
    contract = own ? input.contractRootId : null;
  }
  const r = await pool.query<Row>(
    `insert into tickets (client_id, client, location, description, priority, receiver, receiver_user_id, reporter_phone, history, created_by, created_at, elevator_id, contract_root_id)
     values ((select id from clients where id = $1), $2, $3, $4, $5, $6, $12, $7, jsonb_build_object('open', $9::text), $8, $9::timestamptz, $10, $11)
     returning ${COLS}`,
    [input.clientId, input.client, input.location, input.description, input.priority, receiver.name, input.reporterPhone, by, new Date().toISOString(), input.elevatorId ?? null, contract, receiver.id]);
  return toTicket(r.rows[0]);
}

/** نقل إلى مرحلة بقواعد moveTicket نفسها التي تستعملها الواجهة (تسجيل وقتها، ومحو ما بعدها، وإعادة الفتح) */
export async function setTicketStatus(id: string, to: TicketStatus): Promise<Ticket> {
  if (!TICKET_STATUSES.includes(to)) throw new HttpError(400, "المرحلة غير صالحة");
  if (!isUuid(id)) throw new HttpError(404, "البلاغ غير موجود");
  return withTx(async (c) => {
    const cur = (await c.query<Row>(`select ${COLS} from tickets where id = $1 for update`, [id])).rows[0];
    if (!cur) throw new HttpError(404, "البلاغ غير موجود (ربما حُذف)");
    const t = toTicket(cur);
    if (t.status === to) return t;
    const next = moveTicket(t, to, new Date().toISOString());
    const r = await c.query<Row>(
      `update tickets set status = $2, history = $3::jsonb, completed_at = $4, reopen_count = $5, updated_at = now() where id = $1 returning ${COLS}`,
      [id, next.status, JSON.stringify(next.history), next.completedAt ?? null, next.reopenCount]);
    return toTicket(r.rows[0]);
  });
}

/**
 * تكليف البلاغ: فريق داخلي، أو متعاون، أو كلاهما (واحد على الأقل). المتعاون يتطلب سبب الاستعانة به.
 * clear = إلغاء التكليف كله.
 */
export async function assignTicket(id: string, a: { teamId?: string | null; freelancerId?: string | null; reason?: string; clear?: boolean }, by: string): Promise<Ticket> {
  if (!isUuid(id)) throw new HttpError(404, "البلاغ غير موجود");
  const teamId = a.clear ? null : a.teamId || null, freelancerId = a.clear ? null : a.freelancerId || null;
  const reason = freelancerId ? (a.reason ?? "").replace(/\s+/g, " ").trim() : "";
  if (!a.clear && !teamId && !freelancerId) throw new HttpError(400, "اختر فريقاً أو متعاوناً على الأقل");
  if (freelancerId && !reason) throw new HttpError(400, "اكتب سبب الاستعانة بالمتعاون");
  if (reason.length > 500) throw new HttpError(400, "سبب الاستعانة بالمتعاون طويل جداً (الحد 500 حرف)");
  if (teamId && (!isUuid(teamId) || !(await pool.query(`select 1 from work_teams where id = $1`, [teamId])).rows[0])) throw new HttpError(400, "الفريق غير موجود (ربما حُذف)");
  if (freelancerId && (!isUuid(freelancerId) || !(await pool.query(`select 1 from external_contacts where id = $1 and kind = 'freelancer'`, [freelancerId])).rows[0]))
    throw new HttpError(400, "المتعاون غير موجود (ربما حُذف أو صار مورداً)");
  const r = await pool.query<Row>(
    `update tickets set assigned_team_id = $2, assigned_contact_id = $3, freelancer_reason = $4,
            assigned_at = case when $5 then null else now() end, assigned_by = case when $5 then null else $6::uuid end, updated_at = now()
      where id = $1 returning ${COLS}`, [id, teamId, freelancerId, reason, !!a.clear, by]);
  if (!r.rows[0]) throw new HttpError(404, "البلاغ غير موجود (ربما حُذف)");
  return toTicket(r.rows[0]);
}

/** خيارات التكليف: الفرق والمتعاونون */
export async function assignOptions(): Promise<{ teams: { id: string; name: string }[]; freelancers: { id: string; name: string }[] }> {
  const [teams, freelancers] = await Promise.all([
    pool.query<{ id: string; name: string }>(`select id, name from work_teams order by name`),
    pool.query<{ id: string; name: string }>(`select id, case when trade <> '' then name || ' · ' || trade else name end as name from external_contacts where kind = 'freelancer' order by name`),
  ]);
  return { teams: teams.rows, freelancers: freelancers.rows };
}

/** حذف نهائي؛ يعيد رقم البلاغ وعميله لسجل العمليات */
export async function deleteTicket(id: string): Promise<{ number: number; client: string }> {
  if (!isUuid(id)) throw new HttpError(404, "البلاغ غير موجود");
  const r = await pool.query<{ number: number; client: string }>(`delete from tickets where id = $1 returning number, client`, [id]);
  if (!r.rows[0]) throw new HttpError(404, "البلاغ غير موجود (ربما حُذف)");
  return r.rows[0];
}
