import type { PoolClient } from "pg";
import { db, pgErrorCode, withTx, type Queryable } from "./db";
import { HttpError } from "./errors";
import { lockTicket } from "./tickets-db";
import { fmtQty, type MovementInput, type Part, type PartInput, type PartMovement, type PartOption, type TicketPart, type UsageAction } from "./dispatch-types";

/**
 * مخزون قطع الغيار (ترحيل 012). الرصيد لا يُخزَّن: مجموع الحركات ناقص المحجوز (part_stock_balances).
 * كل كتابة تقفل البلاغ (إن وُجد) ثم القطعة بهذا الترتيب، فطلبان متزامنان على آخر قطعة يُحسبان بالتتابع؛ والقاعدة ترفض السالب أيضاً (P0012).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_PART = "القطعة غير موجودة";
async function stockTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  try { return await withTx(fn); }
  catch (e) { throw pgErrorCode(e) === "P0012" ? new HttpError(409, "الكمية المتاحة لا تكفي") : e; }
}
/** يقفل القطعة، ثم يقرأ رصيدها بعد القفل */
async function lockPart(c: Queryable, id: string): Promise<{ active: boolean; unit: string; available: number }> {
  const p = UUID.test(id) ? (await c.query(`select active, unit from spare_parts where id = $1 for update`, [id])).rows[0] : null;
  if (!p) throw new HttpError(404, NO_PART);
  return { ...p, available: Number((await c.query(`select available from part_stock_balances where part_id = $1`, [id])).rows[0].available) };
}

/* ---------------- القطع والحركات ---------------- */
export async function listParts(showCost: boolean): Promise<Part[]> {
  return (await db.query(`select p.*, b.on_hand, b.reserved, b.available, b.low from spare_parts p join part_stock_balances b on b.part_id = p.id order by p.active desc, p.name, p.code`)).rows.map((r) => ({
    id: r.id, code: r.code, name: r.name, unit: r.unit, unitPrice: Number(r.unit_price), ...(showCost ? { unitCost: r.unit_cost === null ? null : Number(r.unit_cost) } : {}),
    minStock: Number(r.min_stock), location: r.location, active: r.active, onHand: Number(r.on_hand), reserved: Number(r.reserved), available: Number(r.available), low: r.low,
  }));
}
const duplicate = (e: unknown): never => { throw pgErrorCode(e) === "23505" ? new HttpError(409, "رمز القطعة مستخدم لقطعة أخرى") : e; };
export async function createPart(p: PartInput, by: string): Promise<string> {
  return (await db.query(`insert into spare_parts (code, name, unit, unit_price, unit_cost, min_stock, location, active, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
    [p.code, p.name, p.unit, p.unitPrice, p.unitCost ?? null, p.minStock, p.location, p.active, by]).catch(duplicate)).rows[0].id;
}
/** unitCost غائب: لا يراه المستخدم، فيبقى كما هو */
export async function updatePart(id: string, p: PartInput): Promise<void> {
  const r = UUID.test(id) ? await db.query(
    `update spare_parts set code = $2, name = $3, unit = $4, unit_price = $5, unit_cost = case when $6 then $7::numeric else unit_cost end, min_stock = $8, location = $9, active = $10, updated_at = now() where id = $1`,
    [id, p.code, p.name, p.unit, p.unitPrice, p.unitCost !== undefined, p.unitCost ?? null, p.minStock, p.location, p.active]).catch(duplicate) : null;
  if (!r?.rowCount) throw new HttpError(404, NO_PART);
}
export async function addMovement(partId: string, m: MovementInput, by: string): Promise<void> {
  await stockTx(async (c) => {
    const p = await lockPart(c, partId);
    if (p.available + m.quantity < 0) throw new HttpError(409, `المتاح ${fmtQty(p.available)} ${p.unit} فقط (المحجوز للبلاغات لا يُخصم)`);
    await c.query(`insert into part_stock_movements (part_id, kind, quantity, note, created_by) values ($1, $2, $3, $4, $5)`, [partId, m.kind, m.quantity, m.note, by]);
  });
}
const NAME = `coalesce(nullif(u.display_name, ''), u.username, '')`;
export async function partMovements(partId: string): Promise<PartMovement[]> {
  if (!UUID.test(partId)) throw new HttpError(404, NO_PART);
  return (await db.query(
    `select m.*, ${NAME} as by, t.number from part_stock_movements m left join users u on u.id = m.created_by left join ticket_part_usages x on x.id = m.usage_id left join tickets t on t.id = x.ticket_id
      where m.part_id = $1 order by m.created_at desc, m.id limit 100`, [partId])).rows.map((r) => ({
    id: r.id, kind: r.kind, quantity: Number(r.quantity), note: r.note, ticketNumber: r.number, by: r.by, at: r.created_at.toISOString() }));
}

/* ---------------- قطع البلاغ ---------------- */
export async function ticketParts(ticketId: string): Promise<TicketPart[]> {
  return (await db.query(
    `select x.*, p.code, p.name, p.unit, ${NAME} as by from ticket_part_usages x join spare_parts p on p.id = x.part_id left join users u on u.id = coalesce(x.settled_by, x.created_by)
      where x.ticket_id = $1 order by x.created_at, x.id`, [ticketId])).rows.map((r) => ({
    id: r.id, partId: r.part_id, code: r.code, name: r.name, unit: r.unit, quantity: Number(r.quantity), status: r.status, quoted: r.quoted_root_id !== null, by: r.by, at: (r.settled_at ?? r.created_at).toISOString() }));
}
export async function partOptions(): Promise<PartOption[]> {
  return (await db.query(`select p.id, p.code, p.name, p.unit, b.available from spare_parts p join part_stock_balances b on b.part_id = p.id where p.active order by p.name, p.code`)).rows.map((r) => ({ ...r, available: Number(r.available) }));
}
export async function reservePart(ticketId: string, i: { partId: string; quantity: number }, by: string): Promise<{ id: string; number: number }> {
  return stockTx(async (c) => {
    const t = await lockTicket(c, ticketId);
    if (t.status === "resolved") throw new HttpError(409, "البلاغ مغلق. أعد فتحه لإضافة قطع.");
    const p = await lockPart(c, i.partId);
    if (!p.active) throw new HttpError(409, "القطعة موقوفة");
    if (p.available < i.quantity) throw new HttpError(409, `المتاح ${fmtQty(p.available)} ${p.unit} فقط`);
    return { id: (await c.query(`insert into ticket_part_usages (ticket_id, part_id, quantity, created_by) values ($1, $2, $3, $4) returning id`, [ticketId, i.partId, i.quantity, by])).rows[0].id, number: t.number };
  });
}
const NEXT = { consume: "consumed", release: "released", return: "returned" } as const;
/** صرف المحجوز، أو إلغاء حجزه، أو إرجاع المصروف. تكرار الإجراء نفسه لا يكرر حركته */
export async function settleUsage(ticketId: string, usageId: string, action: UsageAction, by: string): Promise<{ number: number; changed: boolean }> {
  return stockTx(async (c) => {
    const t = await lockTicket(c, ticketId);
    const u = UUID.test(usageId) ? (await c.query(`select * from ticket_part_usages where id = $1 and ticket_id = $2`, [usageId, ticketId])).rows[0] : null;
    if (!u) throw new HttpError(404, "القطعة غير مسجلة على هذا البلاغ");
    if (u.status === NEXT[action]) return { number: t.number, changed: false };
    if (u.status !== (action === "return" ? "consumed" : "reserved")) throw new HttpError(409, "تغيّرت حالة القطعة. حدّث الصفحة.");
    await lockPart(c, u.part_id);
    await c.query(`update ticket_part_usages set status = $2, settled_by = $3, settled_at = now() where id = $1`, [usageId, NEXT[action], by]);
    if (action !== "release")
      await c.query(`insert into part_stock_movements (part_id, kind, quantity, usage_id, note, created_by) values ($1, $2, $3, $4, $5, $6)`,
        [u.part_id, action, action === "consume" ? -Number(u.quantity) : Number(u.quantity), usageId, `بلاغ #${t.number}`, by]);
    return { number: t.number, changed: true };
  });
}
