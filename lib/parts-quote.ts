import { db, withTx } from "./db";
import { loadSettings, saveDraft } from "./documents";
import { todayRiyadh } from "./dates";
import { HttpError } from "./errors";
import { documentInputSchema } from "./schemas";
import { QUOTE_DEFAULTS } from "./templates";
import { lockTicket } from "./tickets-db";
import { computeTotals } from "./totals";

/**
 * بنود عرض السعر من قطع البلاغ المحجوزة والمصروفة، بسعر بيعها في المخزون. لكل بلاغ عرض واحد:
 *  - بلا عرض: مسودة جديدة. وله مسودة: تُضاف إليها القطع التي لم تُضف من قبل. تكرار الضغط لا يكرر بنداً (quoted_root_id).
 *  - بند حذفه المستخدم من المسودة لا يعود. وحذف العرض كله يتيح إنشاء غيره.
 */
type Usage = { id: string; name: string; code: string; unit: string; price: number; cost: number | null; quantity: number };
const PENDING = `select u.id, p.name, p.code, p.unit, p.unit_price::float8 as price, p.unit_cost::float8 as cost, u.quantity::float8 as quantity
   from ticket_part_usages u join spare_parts p on p.id = u.part_id where u.ticket_id = $1 and u.status in ('reserved', 'consumed') and u.quoted_root_id is null order by u.created_at, u.id`;
/** القطعة المتكررة بند واحد بمجموع كمياتها */
function lines(list: Usage[]) {
  const out = new Map<string, { description: string; unit: string; quantity: number; unitPrice: number; unitCost?: number }>();
  for (const u of list) {
    const x = out.get(u.code);
    if (x) x.quantity = Math.round((x.quantity + u.quantity) * 100) / 100;
    else out.set(u.code, { description: `${u.name} (${u.code})`, unit: u.unit, quantity: u.quantity, unitPrice: u.price, ...(u.cost === null ? {} : { unitCost: u.cost }) });
  }
  return [...out.values()];
}
export type PartsQuote = { id: string; existing: boolean; added: number };

export async function quoteTicketParts(ticketId: string, userId: string, canEdit: boolean): Promise<PartsQuote> {
  const done = await append(ticketId, canEdit);
  if (done) return done;
  try { return await create(ticketId, userId); }
  catch (e) {
    // ضغطتان متزامنتان: الثانية تنتظر قفل البلاغ ثم تجد عرض الأولى
    const again = e instanceof HttpError && e.status === 409 ? await append(ticketId, canEdit) : null;
    if (again) return again;
    throw e;
  }
}

/** الإضافة إلى عرض البلاغ القائم؛ null = لا عرض له بعد */
const append = (ticketId: string, canEdit: boolean) => withTx(async (c): Promise<PartsQuote | null> => {
  const t = await lockTicket(c, ticketId);
  if (!t.quote) return null;
  const pending = (await c.query<Usage>(PENDING, [ticketId])).rows;
  if (!pending.length) return { id: t.quote.docId, existing: true, added: 0 };
  const d = (await c.query(`select id, vat_rate, meta from documents where root_id = $1 and doc_type = 'quote' and status = 'draft' order by revision desc limit 1 for update`, [t.quote.rootId])).rows[0];
  if (!d) throw new HttpError(409, "عرض البلاغ معتمد فلا تُضاف إليه بنود. أنشئ مراجعة له ثم أعد المحاولة.");
  if (!canEdit) throw new HttpError(403, "للبلاغ مسودة عرض سعر، وإضافة القطع إليها تتطلب صلاحية تعديل عروض الأسعار");
  const add = lines(pending), from = Number((await c.query(`select coalesce(max(position), 0) as n from document_items where document_id = $1`, [d.id])).rows[0].n);
  for (const [i, x] of add.entries())
    await c.query(`insert into document_items (document_id, position, description, unit, quantity, unit_price, unit_cost) values ($1, $2, $3, $4, $5, $6, $7)`, [d.id, from + i + 1, x.description, x.unit, x.quantity, x.unitPrice, x.unitCost ?? null]);
  const all = (await c.query(`select quantity::float8 as quantity, unit_price::float8 as "unitPrice" from document_items where document_id = $1`, [d.id])).rows;
  const sum = computeTotals(all, Number(d.vat_rate), d.meta?.discount);
  await c.query(`update documents set subtotal = $2, vat_amount = $3, total = $4, updated_at = now() where id = $1`, [d.id, sum.subtotal, sum.vatAmount, sum.total]);
  await c.query(`update ticket_part_usages set quoted_root_id = $2 where id = any($1::uuid[])`, [pending.map((u) => u.id), t.quote.rootId]);
  return { id: d.id, existing: true, added: add.length };
});

async function create(ticketId: string, userId: string): Promise<PartsQuote> {
  const pending = (await db.query<Usage>(PENDING, [ticketId])).rows;
  if (!pending.length) throw new HttpError(400, "لا قطع محجوزة أو مصروفة على هذا البلاغ");
  const t = (await db.query(
    `select t.location, t.contract_root_id, e.building_id, cl.id, cl.name, cl.vat_number, cl.address, cl.contact_person, cl.phone, cl.email
       from tickets t left join clients cl on cl.id = t.client_id left join elevators e on e.id = t.elevator_id where t.id = $1`, [ticketId])).rows[0];
  if (!t?.id) throw new HttpError(409, "البلاغ غير مرتبط بعميل مسجّل. أصدر عرض السعر من صفحة عرض سعر جديد واختر العميل.");
  const input = documentInputSchema.parse({
    docType: "quote", title: QUOTE_DEFAULTS.title, issueDate: todayRiyadh(), validUntil: "", vatRate: (await loadSettings()).vatRate, projectLocation: t.location, fromTicket: ticketId,
    client: { id: t.id, name: t.name, vatNumber: t.vat_number ?? "", address: t.address ?? "", contactPerson: t.contact_person ?? "", phone: t.phone ?? "", email: t.email ?? "" },
    meta: { notes: QUOTE_DEFAULTS.notes, ...(t.building_id ? { buildingId: t.building_id, site: t.location } : {}) },
    items: lines(pending), clauses: [], quoteTracking: { status: "prepared", note: "", contractRootId: t.contract_root_id ?? "" },
  });
  return { id: await saveDraft(input, userId, { ticketUsageIds: pending.map((u) => u.id) }), existing: false, added: input.items.length };
}
