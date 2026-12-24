import { pool } from "./db";
import { HttpError } from "./errors";
import { todayRiyadh } from "./dates";
import type { ExternalKind } from "./external-labels";

/**
 * التعاملات الخارجية على العقود (db/migrations/027_external_transactions.sql): ما يورّده مورد أو ينجزه متعاون لعقد وتكلفته.
 * عرضها وتسجيلها لمن يرى التكلفة (costs.view)؛ مفتاح العقد root_id فيبقى التعامل عبر مراجعاته.
 */
export type ExternalTransaction = {
  id: string; description: string; amount: number; date: string;
  contactId: string; contactName: string; contactKind: ExternalKind;
  contractRootId: string; contractDocId: string; contractSerial: string | null; clientName: string;
  createdBy: string;
  ticketId: string | null; ticketNumber: number | null;   // البلاغ الذي صُرفت عليه (اختياري)
};

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const SELECT = `select t.id, t.description, t.amount, t.occurred_on::text as date, t.contact_id, e.name as contact_name, e.kind as contact_kind,
    t.contract_root_id, d.id as doc_id, d.serial_number, cl.name as client_name, coalesce(u.display_name, '') as created_by,
    t.ticket_id, (select k.number from tickets k where k.id = t.ticket_id) as ticket_number
  from external_transactions t
  join external_contacts e on e.id = t.contact_id
  join lateral (select id, serial_number, client_id from documents where root_id = t.contract_root_id order by (status = 'confirmed') desc, revision desc limit 1) d on true
  join clients cl on cl.id = d.client_id
  left join users u on u.id = t.created_by`;
type Row = { id: string; description: string; amount: string; date: string; contact_id: string; contact_name: string; contact_kind: ExternalKind;
  contract_root_id: string; doc_id: string; serial_number: string | null; client_name: string; created_by: string; ticket_id: string | null; ticket_number: number | null };
const map = (r: Row): ExternalTransaction => ({
  id: r.id, description: r.description, amount: Number(r.amount), date: r.date, contactId: r.contact_id, contactName: r.contact_name, contactKind: r.contact_kind,
  contractRootId: r.contract_root_id, contractDocId: r.doc_id, contractSerial: r.serial_number, clientName: r.client_name, createdBy: r.created_by,
  ticketId: r.ticket_id, ticketNumber: r.ticket_number,
});

/** بلاغات يُربط بها تعامل على العقد: بلاغات العقد، وبلاغات عميله غير المرتبطة بعقد (الأحدث أولاً) */
export async function contractTicketOptions(rootId: string): Promise<{ id: string; label: string }[]> {
  const { rows } = await pool.query(
    `select k.id, k.number, k.description from tickets k
      where k.contract_root_id = $1
         or (k.contract_root_id is null and k.client_id = (select client_id from documents where root_id = $1 order by (status = 'confirmed') desc, revision desc limit 1))
      order by k.created_at desc limit 100`, [rootId]);
  return rows.map((r) => ({ id: r.id, label: `#${r.number} — ${r.description.length > 60 ? `${r.description.slice(0, 60)}…` : r.description}` }));
}

export async function contractTransactions(rootId: string): Promise<ExternalTransaction[]> {
  return (await pool.query<Row>(`${SELECT} where t.contract_root_id = $1 order by t.occurred_on desc, t.created_at desc`, [rootId])).rows.map(map);
}
export async function contactTransactions(contactId: string): Promise<ExternalTransaction[]> {
  if (!isUuid(contactId)) throw new HttpError(404, "الجهة غير موجودة");
  return (await pool.query<Row>(`${SELECT} where t.contact_id = $1 order by t.occurred_on desc, t.created_at desc limit 500`, [contactId])).rows.map(map);
}

export async function addTransaction(i: { contractRootId: string; contactId: string; description: string; amount: number; date?: string; ticketId?: string | null }, by: string): Promise<string> {
  const description = i.description.replace(/\s+/g, " ").trim();
  if (!description) throw new HttpError(400, "اكتب وصف التعامل");
  if (description.length > 200) throw new HttpError(400, "وصف التعامل طويل جداً (الحد 200 حرف)");
  const amount = Math.round(Number(i.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount < 0 || amount > 99_999_999) throw new HttpError(400, "التكلفة يجب أن تكون مبلغاً صحيحاً");
  const date = i.date || todayRiyadh();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new HttpError(400, "تاريخ التعامل غير صالح");
  if (!isUuid(i.contractRootId) || !(await pool.query(`select 1 from documents where id = $1 and doc_type = 'contract'`, [i.contractRootId])).rows[0])
    throw new HttpError(404, "العقد غير موجود");
  if (!isUuid(i.contactId) || !(await pool.query(`select 1 from external_contacts where id = $1`, [i.contactId])).rows[0])
    throw new HttpError(404, "الجهة الخارجية غير موجودة (ربما حُذفت)");
  const ticketId = i.ticketId || null;
  if (ticketId && (!isUuid(ticketId) || !(await contractTicketOptions(i.contractRootId)).some((t) => t.id === ticketId)))
    throw new HttpError(400, "البلاغ ليس من بلاغات هذا العقد أو عميله");
  return (await pool.query(
    `insert into external_transactions (contract_root_id, contact_id, description, amount, occurred_on, created_by, ticket_id) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
    [i.contractRootId, i.contactId, description, amount, date, by, ticketId])).rows[0].id;
}
export async function deleteTransaction(id: string): Promise<{ description: string; contractRootId: string }> {
  if (!isUuid(id)) throw new HttpError(404, "التعامل غير موجود");
  const r = (await pool.query(`delete from external_transactions where id = $1 returning description, contract_root_id`, [id])).rows[0];
  if (!r) throw new HttpError(404, "التعامل غير موجود (ربما حُذف)");
  return { description: r.description, contractRootId: r.contract_root_id };
}
