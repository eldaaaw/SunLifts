import { pool, withTx, type Queryable } from "./db";
import { toDateStr, todayRiyadh } from "./dates";
import { HttpError } from "./errors";

/* ------------------------------------------------------------------ */
/* العمولة = قيمة العقد (قبل الضريبة) في النسخة المعتمدة الحالية × النسبة، */
/* أو مبلغ ثابت يُحدَّد للعقد (لا يتغير بتغيّر قيمته).                       */
/* إن لم يُعتمد العقد بعد فهي «متوقعة» ولا تدخل في الإجماليات ولا يُسجَّل لها تسليم. */
/* ------------------------------------------------------------------ */
const CUR = `
  agg as (
    select root_id, max(revision) as max_rev,
           max(revision) filter (where status = 'confirmed') as official_rev
      from documents where doc_type = 'contract' group by root_id
  ), cur as (
    select a.root_id, sd.id as doc_id, sd.serial_number, sd.title, sd.subtotal as base,
           (a.official_rev is not null) as official, rd.issue_date as root_date, cl.name as client_name,
           coalesce(tr.state, 'active') as contract_state
      from agg a
      join documents sd on sd.root_id = a.root_id and sd.revision = coalesce(a.official_rev, a.max_rev)
      join documents rd on rd.id = a.root_id
      join clients cl on cl.id = sd.client_id
      left join contract_tracking tr on tr.root_id = a.root_id
  ), paid as (
    select root_id, sum(amount) as paid from commission_payments group by root_id
  ), adj as (
    select commission_root_id as root_id, sum(amount) as adjustment from commission_adjustments group by commission_root_id
  ), lines as (
    select cm.root_id, cm.agent_id, cm.percent, cm.fixed_amount, cm.note, cur.doc_id, cur.serial_number, cur.title, cur.client_name,
           cur.official, cur.root_date, cur.base, cur.contract_state,
           -- العمولة = المحسوبة (نسبة أو مبلغ ثابت) + تسوياتها، ولا تنزل عن صفر
           greatest(0, round(coalesce(cm.fixed_amount, cur.base * cm.percent / 100), 2) + coalesce(adj.adjustment, 0)) as amount,
           coalesce(adj.adjustment, 0) as adjustment, coalesce(paid.paid, 0) as paid
      from commissions cm join cur on cur.root_id = cm.root_id left join paid on paid.root_id = cm.root_id left join adj on adj.root_id = cm.root_id
  )`;

export type Agent = { id: string; name: string; phone: string; defaultPercent: number | null; notes: string; active: boolean };
export type CommissionLine = {
  rootId: string; docId: string; agentId: string; agentName?: string; note: string;
  percent: number | null; fixedAmount: number | null;     // أحدهما فقط: نسبة أو مبلغ ثابت
  adjustment: number;                                      // مجموع تسويات العمولة (داخل amount)
  serialNumber: string | null; title: string; clientName: string; official: boolean; date: string;
  base: number; amount: number; paid: number; balance: number; contractState: "active" | "pending" | "cancelled";
  state: "none" | "pending_contract" | "unpaid" | "partial" | "paid" | "overpaid";
};
export type Payment = { id: string; rootId: string; amount: number; paidOn: string; note: string };
export type AgentSummary = Agent & { contracts: number; baseTotal: number; commissionTotal: number; paidTotal: number; balance: number; pendingDrafts: number };

const num = (v: unknown) => Number(v ?? 0);
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
// صفوف القاعدة: numeric يصل نصاً، والتاريخ نصاً أو Date
type Numeric = string | number | null;
type AgentRow = { id: string; name: string; phone: string | null; default_percent: Numeric; notes: string | null; active: boolean };
type LineRow = {
  root_id: string; doc_id: string; agent_id: string; agent_name: string; note: string | null; percent: Numeric; fixed_amount: Numeric; adjustment: Numeric;
  serial_number: string | null; title: string; client_name: string; official: boolean; root_date: unknown; base: Numeric; amount: Numeric; paid: Numeric;
  contract_state: CommissionLine["contractState"] | null;
};
type PaymentRow = { id: string; root_id: string; amount: Numeric; paid_on: unknown; note: string | null };
type AgentSummaryRow = AgentRow & { contracts: number; base_total: Numeric; commission_total: Numeric; paid_total: Numeric; pending_drafts: number };
const mapAgent = (r: AgentRow): Agent => ({ id: r.id, name: r.name, phone: r.phone ?? "", defaultPercent: r.default_percent == null ? null : num(r.default_percent), notes: r.notes ?? "", active: r.active });

function lineState(official: boolean, amount: number, paid: number): CommissionLine["state"] {
  // عمولة صفر (نسبة 0 أو مبلغ 0) ولا تسليم: لا شيء محفوظ ولا متوقع. إن سُلِّم شيء رغم ذلك فهي «زيادة مدفوعة» أدناه
  if (amount <= 0.004 && paid <= 0.004) return "none";
  if (!official) return "pending_contract";
  if (paid > amount + 0.004) return "overpaid";
  if (paid <= 0) return "unpaid";
  return paid >= amount - 0.004 ? "paid" : "partial";
}
const mapLine = (r: LineRow): CommissionLine => {
  const amount = num(r.amount), paid = num(r.paid), official = r.official;
  return {
    rootId: r.root_id, docId: r.doc_id, agentId: r.agent_id, agentName: r.agent_name, note: r.note ?? "",
    percent: r.percent == null ? null : num(r.percent), fixedAmount: r.fixed_amount == null ? null : num(r.fixed_amount), adjustment: num(r.adjustment),
    serialNumber: r.serial_number, title: r.title, clientName: r.client_name, official, date: toDateStr(r.root_date),
    base: num(r.base), amount, paid, balance: official ? round2(amount - paid) : 0, state: lineState(official, amount, paid),
    contractState: r.contract_state ?? "active",
  };
};
const mapPayment = (r: PaymentRow): Payment => ({ id: r.id, rootId: r.root_id, amount: num(r.amount), paidOn: toDateStr(r.paid_on), note: r.note ?? "" });

/* ---------------- المناديب ---------------- */
export async function listAgents(includeInactive = false): Promise<Agent[]> {
  const { rows } = await pool.query(`select * from agents ${includeInactive ? "" : "where active"} order by active desc, name`);
  return rows.map(mapAgent);
}
export async function getAgent(id: string): Promise<Agent | null> {
  const { rows } = await pool.query(`select * from agents where id = $1`, [id]);
  return rows[0] ? mapAgent(rows[0]) : null;
}
export async function createAgent(i: { name: string; phone?: string; defaultPercent?: number | null; notes?: string }): Promise<Agent> {
  const name = i.name?.trim();
  if (!name) throw new HttpError(400, "اسم المندوب مطلوب");
  if (i.defaultPercent != null && (i.defaultPercent < 0 || i.defaultPercent > 100)) throw new HttpError(400, "النسبة بين 0 و100");
  const { rows } = await pool.query(
    `insert into agents (name, phone, default_percent, notes) values ($1,$2,$3,$4) returning *`,
    [name, i.phone?.trim() || null, i.defaultPercent ?? null, i.notes?.trim() || null]
  );
  return mapAgent(rows[0]);
}
export async function updateAgent(id: string, i: Partial<{ name: string; phone: string; defaultPercent: number | null; notes: string; active: boolean }>): Promise<Agent> {
  const cur = await getAgent(id);
  if (!cur) throw new HttpError(404, "المندوب غير موجود");
  const name = (i.name ?? cur.name).trim();
  if (!name) throw new HttpError(400, "اسم المندوب مطلوب");
  const dp = i.defaultPercent === undefined ? cur.defaultPercent : i.defaultPercent;
  if (dp != null && (dp < 0 || dp > 100)) throw new HttpError(400, "النسبة بين 0 و100");
  const { rows } = await pool.query(
    `update agents set name=$2, phone=$3, default_percent=$4, notes=$5, active=$6 where id=$1 returning *`,
    [id, name, (i.phone ?? cur.phone).trim() || null, dp, (i.notes ?? cur.notes).trim() || null, i.active ?? cur.active]
  );
  return mapAgent(rows[0]);
}

/** حذف مندوب لا عقود له. من لعقوده عمولات يُوقَف (نشط=لا) بدل الحذف كي لا تضيع سجلات العمولات */
export async function deleteAgent(id: string): Promise<void> {
  const n = Number((await pool.query(`select count(*) n from commissions where agent_id = $1`, [id])).rows[0].n);
  if (n > 0) throw new HttpError(409, `لهذا المندوب ${n} عقد/عمولة. لا يُحذف حفاظاً على سجل العمولات، أوقفه (ألغِ «نشط») ليختفي من القوائم.`);
  const r = await pool.query(`delete from agents where id = $1`, [id]);
  if (r.rowCount === 0) throw new HttpError(404, "المندوب غير موجود");
}

export async function getAgentSummaries(): Promise<AgentSummary[]> {
  const { rows } = await pool.query(
    `with ${CUR}
     select a.*,
            count(l.root_id) filter (where l.official)::int as contracts,
            coalesce(sum(l.base)   filter (where l.official), 0) as base_total,
            coalesce(sum(l.amount) filter (where l.official), 0) as commission_total,
            coalesce(sum(l.paid), 0) as paid_total,
            count(l.root_id) filter (where not l.official)::int as pending_drafts
       from agents a left join lines l on l.agent_id = a.id
      group by a.id order by a.active desc, a.name`
  );
  return rows.map((r: AgentSummaryRow) => ({
    ...mapAgent(r), contracts: r.contracts, baseTotal: num(r.base_total), commissionTotal: num(r.commission_total),
    paidTotal: num(r.paid_total), balance: round2(num(r.commission_total) - num(r.paid_total)), pendingDrafts: r.pending_drafts,
  }));
}

export async function getAgentLines(agentId: string): Promise<CommissionLine[]> {
  const { rows } = await pool.query(`with ${CUR} select * from lines where agent_id = $1 order by root_date desc, serial_number desc nulls last`, [agentId]);
  return rows.map(mapLine);
}

/** كل أسطر العمولات (لتقرير المناديب) */
export async function getAllCommissionLines(): Promise<CommissionLine[]> {
  const { rows } = await pool.query(`with ${CUR} select l.*, a.name as agent_name from lines l join agents a on a.id = l.agent_id order by a.name, l.root_date desc, l.serial_number desc nulls last`);
  return rows.map(mapLine);
}

export async function getPayments(rootIds: string[]): Promise<Record<string, Payment[]>> {
  const out: Record<string, Payment[]> = {};
  if (!rootIds.length) return out;
  const { rows } = await pool.query(`select * from commission_payments where root_id = any($1::uuid[]) order by paid_on desc, created_at desc`, [rootIds]);
  for (const r of rows) (out[r.root_id] ??= []).push(mapPayment(r));
  return out;
}

/** عمولة عقد واحد (أو null إن لم يكن له مندوب) مع دفعاتها */
export async function getCommission(rootId: string): Promise<{ line: CommissionLine; agent: Agent; payments: Payment[] } | null> {
  const { rows } = await pool.query(`with ${CUR} select l.*, a.name as agent_name from lines l join agents a on a.id = l.agent_id where l.root_id = $1`, [rootId]);
  if (!rows[0]) return null;
  const agent = await getAgent(rows[0].agent_id);
  return { line: mapLine(rows[0]), agent: agent!, payments: (await getPayments([rootId]))[rootId] ?? [] };
}

/* ---------------- تعيين العمولة وتسجيل التسليم ---------------- */

/** أساس العمولة: مبلغ ثابت إن وُجد، وإلا نسبة من قيمة العقد قبل الضريبة */
export type CommissionBasis = { percent?: number; fixedAmount?: number };

/** يُستدعى من حفظ المسودة (داخل معاملتها) ومن واجهة العقد المعتمد */
export async function upsertCommission(q: Queryable, rootId: string, agentId: string | undefined, basis: CommissionBasis, note?: string) {
  const doc = (await q.query(`select doc_type from documents where id = $1`, [rootId])).rows[0];
  if (!doc) throw new HttpError(404, "العقد غير موجود");
  if (doc.doc_type !== "contract") throw new HttpError(400, "العمولة للعقود فقط");

  if (!agentId) {                                      // إزالة المندوب
    const p = (await q.query(`select count(*)::int as n from commission_payments where root_id = $1`, [rootId])).rows[0].n;
    if (p > 0) throw new HttpError(409, "لا يمكن إزالة المندوب بعد تسجيل تسليم عمولة. احذف الدفعات أولاً.");
    const adj = (await q.query(`select count(*)::int as n from commission_adjustments where commission_root_id = $1`, [rootId])).rows[0].n;
    if (adj > 0) throw new HttpError(409, "لعمولة هذا العقد تسويات مسجلة، فلا يُزال المندوب.");
    await q.query(`delete from commissions where root_id = $1`, [rootId]);
    return;
  }
  const fixed = basis.fixedAmount, percent = fixed == null ? basis.percent : null;
  if (fixed != null && !(Number.isFinite(fixed) && fixed >= 0 && fixed < 1e12)) throw new HttpError(400, "مبلغ العمولة غير صالح");
  if (fixed == null && (percent == null || Number.isNaN(percent) || percent < 0 || percent > 100)) throw new HttpError(400, "نسبة العمولة بين 0 و100");
  if (!(await q.query(`select 1 from agents where id = $1`, [agentId])).rows[0]) throw new HttpError(404, "المندوب غير موجود");
  await q.query(
    `insert into commissions (root_id, agent_id, percent, fixed_amount, note) values ($1,$2,$3,$4,$5)
     on conflict (root_id) do update set agent_id = excluded.agent_id, percent = excluded.percent, fixed_amount = excluded.fixed_amount,
       note = coalesce(excluded.note, commissions.note), updated_at = now()`,
    [rootId, agentId, percent, fixed == null ? null : round2(fixed), note ?? null]
  );
}
export const setCommission = (rootId: string, agentId: string | undefined, basis: CommissionBasis, note?: string) =>
  withTx((c) => upsertCommission(c, rootId, agentId, basis, note));

/* ---------------- تسويات العمولة (db/migrations/029_financial_fixes.sql) ---------------- */
export type Adjustment = { id: string; amount: number; reason: string; by: string; at: string };

export async function getAdjustments(rootId: string): Promise<Adjustment[]> {
  const { rows } = await pool.query(
    `select a.id, a.amount, a.reason, coalesce(u.display_name, '') as by, a.created_at from commission_adjustments a left join users u on u.id = a.created_by
      where a.commission_root_id = $1 order by a.created_at desc`, [rootId]);
  return rows.map((r) => ({ id: r.id, amount: num(r.amount), reason: r.reason, by: r.by, at: new Date(r.created_at).toISOString() }));
}
/** زيادة (موجب) أو خصم (سالب) بسبب مكتوب، فوق العمولة المحسوبة. لا تُسجَّل بلا مندوب */
export async function addAdjustment(rootId: string, amount: number, reason: string, by: string): Promise<void> {
  const a = round2(Number(amount)), why = reason.replace(/\s+/g, " ").trim();
  if (!Number.isFinite(a) || a === 0 || Math.abs(a) > 99_999_999) throw new HttpError(400, "مبلغ التسوية يجب أن يكون رقماً غير صفر");
  if (!why) throw new HttpError(400, "اكتب سبب التسوية");
  if (why.length > 500) throw new HttpError(400, "سبب التسوية طويل جداً (الحد 500 حرف)");
  if (!(await pool.query(`select 1 from commissions where root_id = $1`, [rootId])).rows[0]) throw new HttpError(404, "لا توجد عمولة لهذا العقد (عيّن مندوباً أولاً)");
  await pool.query(`insert into commission_adjustments (commission_root_id, amount, reason, created_by) values ($1,$2,$3,$4)`, [rootId, a, why, by]);
}
export async function deleteAdjustment(id: string): Promise<string> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "التسوية غير موجودة");
  const r = (await pool.query(`delete from commission_adjustments where id = $1 returning commission_root_id`, [id])).rows[0];
  if (!r) throw new HttpError(404, "التسوية غير موجودة (ربما حُذفت)");
  return r.commission_root_id;
}

/** تسجيل تسليم عمولة (كلها أو جزء منها). لا يتجاوز الرصيد المتبقي، ولا يُسجَّل قبل اعتماد العقد. */
export async function addPayment(rootId: string, amount: number, paidOn?: string, note?: string): Promise<Payment> {
  if (!(amount > 0)) throw new HttpError(400, "المبلغ يجب أن يكون أكبر من صفر");
  const date = paidOn && /^\d{4}-\d{2}-\d{2}$/.test(paidOn) ? paidOn : todayRiyadh();
  return withTx(async (c) => {
    await c.query(`select 1 from commissions where root_id = $1 for update`, [rootId]);   // يمنع سباق دفعتين متزامنتين
    const { rows } = await c.query(`with ${CUR} select * from lines where root_id = $1`, [rootId]);
    if (!rows[0]) throw new HttpError(404, "لا توجد عمولة لهذا العقد");
    const line = mapLine(rows[0]);
    if (!line.official) throw new HttpError(409, "اعتمد العقد أولاً قبل تسجيل تسليم العمولة");
    if (round2(amount) > line.balance + 0.004) throw new HttpError(409, `المبلغ أكبر من الرصيد المتبقي (${line.balance.toFixed(2)})`);
    const r = await c.query(`insert into commission_payments (root_id, amount, paid_on, note) values ($1,$2,$3,$4) returning *`, [rootId, round2(amount), date, note?.trim() || null]);
    return mapPayment(r.rows[0]);
  });
}
export async function deletePayment(id: string): Promise<void> {
  const r = await pool.query(`delete from commission_payments where id = $1`, [id]);
  if (!r.rowCount) throw new HttpError(404, "الدفعة غير موجودة");
}
