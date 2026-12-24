import type { PoolClient } from "pg";
import { pool, pgErrorCode, withTx } from "./db";
import { HttpError } from "./errors";
import { round2 } from "./totals";
import { latinDigits, parseAmount, vatError } from "./vat";
import { addEntry as addPayrollEntry, deleteEntry as deletePayrollEntry, type Actor } from "./payroll";
import { createPurchaseInvoice } from "./purchase-invoices";
import {
  KIND, MANUAL_KINDS, PARTY_ROLES, custodyStatus,
  type Collection, type Custody, type EntryKind, type Party, type PartyEntry, type PartyRole, type PartySummary,
} from "./accounts-types";

/*
 * الحسابات الجارية والعهد:
 *  - رصيد الشخص = مجموع (المبلغ × إشارة النوع): الموجب «عليه لنا» والسالب «له علينا».
 *  - متبقي العهدة = مجموع (المبلغ × أثر النوع على العهدة) لحركاتها.
 *  - «خصم من رصيده لدينا» لا يغيّر الرصيد (الرصيد صافٍ أصلاً)، بل يقفل العهدة مقابل ما له علينا.
 */
type Q = Pick<PoolClient, "query">;
const MAX = 10_000_000;
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const clean = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const caseOf = (field: "sign" | "custody", a = "e") =>
  `(case ${a}.kind ${(Object.keys(KIND) as EntryKind[]).map((k) => `when '${k}' then ${KIND[k][field]}`).join(" ")} else 0 end)`;
/** المبلغ بإشارته على الرصيد / على العهدة */
export const SIGNED_SQL = (a = "e") => `${a}.amount * ${caseOf("sign", a)}`;
const CUSTODY_SQL = (a = "e") => `${a}.amount * ${caseOf("custody", a)}`;
const userName = (col: string) => `(select coalesce(nullif(u.display_name, ''), u.username) from users u where u.id = ${col})`;

function amountOf(v: unknown, label = "المبلغ"): number {
  const n = parseAmount(latinDigits(String(v ?? "")));
  if (!Number.isFinite(n) || n <= 0) throw new HttpError(400, `اكتب ${label} بالأرقام (أكبر من صفر)`);
  if (n >= MAX) throw new HttpError(400, `${label} كبير جداً`);
  return round2(n);
}
function dateOf(v: unknown, label = "التاريخ"): string {
  if (!isDate(v)) throw new HttpError(400, `اختر ${label}`);
  return v;
}

/* ---------------- الأشخاص ---------------- */
const PARTY_COLS = `p.id, p.name, p.phone, p.role, p.note, p.active, p.employee_id, emp.name as employee_name,
  coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name) order by c.name) from clients c where c.party_id = p.id), '[]') as clients`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- صف SQL
const toParty = (r: any): Party => ({
  id: r.id, name: r.name, phone: r.phone, role: r.role, note: r.note, active: r.active,
  employeeId: r.employee_id, employeeName: r.employee_name, clients: r.clients,
});

export async function partyOptions(): Promise<{ id: string; name: string; role: PartyRole; employeeId: string | null }[]> {
  const { rows } = await pool.query(`select id, name, role, employee_id from parties where active order by name`);
  return rows.map((r) => ({ id: r.id, name: r.name, role: r.role, employeeId: r.employee_id }));
}

export async function getParty(id: string, c: Q = pool): Promise<Party> {
  const r = isUuid(id) ? (await c.query(`select ${PARTY_COLS} from parties p left join payroll_employees emp on emp.id = p.employee_id where p.id = $1`, [id])).rows[0] : null;
  if (!r) throw new HttpError(404, "الشخص غير موجود (ربما حُذف)");
  return toParty(r);
}

export async function listParties(today: string): Promise<PartySummary[]> {
  const [{ rows }, custodies] = await Promise.all([
    pool.query(
      `select ${PARTY_COLS},
              coalesce((select sum(${SIGNED_SQL()}) from party_entries e where e.party_id = p.id), 0)::float8 as balance,
              (select max(e.entry_date)::text from party_entries e where e.party_id = p.id) as last_at
         from parties p left join payroll_employees emp on emp.id = p.employee_id
        order by p.active desc, p.name`),
    listCustodies({}, today),
  ]);
  return rows.map((r) => {
    const mine = custodies.filter((c) => c.partyId === r.id && (c.status === "open" || c.status === "overdue"));
    return {
      ...toParty(r), balance: round2(r.balance), lastAt: r.last_at,
      custodyOpen: round2(mine.reduce((t, c) => t + c.remaining, 0)), custodyOverdue: mine.filter((c) => c.status === "overdue").length,
    };
  });
}

function checkParty(v: Record<string, unknown>) {
  const name = clean(v.name, 201);
  if (!name) throw new HttpError(400, "اكتب اسم الشخص");
  if (name.length > 200) throw new HttpError(400, "الاسم طويل جداً");
  const phone = latinDigits(clean(v.phone, 30));
  const role = String(v.role ?? "other") as PartyRole;
  if (!PARTY_ROLES.some((x) => x.value === role)) throw new HttpError(400, "الصفة غير صحيحة");
  const note = clean(v.note, 500);
  const employeeId = v.employeeId ? String(v.employeeId) : null;
  if (employeeId && !isUuid(employeeId)) throw new HttpError(400, "الموظف غير صحيح");
  return { name, phone, role, note, employeeId, active: v.active !== false };
}
async function saveParty(sql: string, args: unknown[]) {
  try { return (await pool.query(sql, args)).rows[0]; } catch (x) {
    if (pgErrorCode(x) === "23505") throw new HttpError(409, "هذا الموظف مربوط بشخص آخر في الحسابات");
    if (pgErrorCode(x) === "23503") throw new HttpError(400, "الموظف غير موجود");
    throw x;
  }
}
export async function createParty(v: Record<string, unknown>, by: string): Promise<string> {
  const p = checkParty(v);
  return (await saveParty(`insert into parties (name, phone, role, note, employee_id, created_by) values ($1,$2,$3,$4,$5,$6) returning id`,
    [p.name, p.phone, p.role, p.note, p.employeeId, by])).id;
}
export async function updateParty(id: string, v: Record<string, unknown>): Promise<string> {
  if (!isUuid(id)) throw new HttpError(404, "الشخص غير موجود");
  const p = checkParty(v);
  const r = await saveParty(`update parties set name = $2, phone = $3, role = $4, note = $5, employee_id = $6, active = $7 where id = $1 returning name`,
    [id, p.name, p.phone, p.role, p.note, p.employeeId, p.active]);
  if (!r) throw new HttpError(404, "الشخص غير موجود (ربما حُذف)");
  return r.name;
}
export async function deleteParty(id: string): Promise<string> {
  if (!isUuid(id)) throw new HttpError(404, "الشخص غير موجود");
  const n = Number((await pool.query(`select count(*) n from party_entries where party_id = $1`, [id])).rows[0].n);
  if (n) throw new HttpError(409, "على هذا الشخص حركات مسجلة، فلا يُحذف. أوقفه بدل ذلك.");
  await pool.query(`delete from custodies where party_id = $1`, [id]);
  const r = (await pool.query(`delete from parties where id = $1 returning name`, [id])).rows[0];
  if (!r) throw new HttpError(404, "الشخص غير موجود (ربما حُذف)");
  return r.name;
}
/** العميل «تابع لـ» شخص (null يفك الربط) */
export async function setClientParty(clientId: string, partyId: string | null): Promise<void> {
  if (!isUuid(clientId)) throw new HttpError(404, "العميل غير موجود");
  if (partyId !== null && !isUuid(partyId)) throw new HttpError(400, "الشخص غير صحيح");
  const r = await pool.query(`update clients set party_id = $2 where id = $1`, [clientId, partyId]).catch((x) => {
    if (pgErrorCode(x) === "23503") throw new HttpError(400, "الشخص غير موجود");
    throw x;
  });
  if (!r.rowCount) throw new HttpError(404, "العميل غير موجود");
}

/* ---------------- الحركات وكشف الحساب ---------------- */
const ENTRY_SELECT = `select e.id, e.party_id, e.kind, e.amount::float8 amount, e.entry_date::text d, e.category, e.note, e.custody_id, cu.number custody_number,
    e.payment_id, i.number invoice_number, cl.name client_name, e.payroll_entry_id, e.purchase_invoice_id, fe.name for_employee_name,
    e.supplier, e.invoice_number as inv_no, ${userName("e.created_by")} created_by_name, ${userName("e.updated_by")} updated_by_name
  from party_entries e left join custodies cu on cu.id = e.custody_id left join payments pay on pay.id = e.payment_id
  left join invoices i on i.id = pay.invoice_id left join clients cl on cl.id = pay.client_id left join payroll_employees fe on fe.id = e.for_employee_id`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- صف SQL
const toEntry = (r: any, balance: number): PartyEntry => ({
  id: r.id, partyId: r.party_id, kind: r.kind, amount: r.amount, date: r.d, category: r.category, note: r.note,
  custodyId: r.custody_id, custodyNumber: r.custody_number, paymentId: r.payment_id, invoiceNumber: r.invoice_number, clientName: r.client_name,
  payrollEntryId: r.payroll_entry_id, purchaseInvoiceId: r.purchase_invoice_id, forEmployeeName: r.for_employee_name,
  supplier: r.supplier, invoiceNumberText: r.inv_no ?? "", createdByName: r.created_by_name, updatedByName: r.updated_by_name,
  balance: round2(balance),
});

export type PartyStatement = {
  party: Party; opening: number; entries: PartyEntry[]; custodies: Custody[];
  totals: { debit: number; credit: number; closing: number; balance: number; custodyOpen: number; available: number };
};
/** كشف حساب الشخص: الرصيد الافتتاحي قبل «من»، والحركات ورصيد بعد كل منها، وعهده */
export async function partyStatement(id: string, today: string, from?: string, to?: string): Promise<PartyStatement> {
  const party = await getParty(id);
  const f = from && isDate(from) ? from : null, t = to && isDate(to) ? to : null;
  const [open, rows, all, custodies] = await Promise.all([
    f ? pool.query(`select coalesce(sum(${SIGNED_SQL()}), 0)::float8 b from party_entries e where e.party_id = $1 and e.entry_date < $2::date`, [id, f]) : null,
    pool.query(`${ENTRY_SELECT}
      where e.party_id = $1 and ($2::date is null or e.entry_date >= $2::date) and ($3::date is null or e.entry_date <= $3::date)
      order by e.entry_date, e.created_at`, [id, f, t]),
    pool.query(`select coalesce(sum(${SIGNED_SQL()}), 0)::float8 b from party_entries e where e.party_id = $1`, [id]),
    listCustodies({ partyId: id }, today),
  ]);
  const opening = open ? open.rows[0].b : 0;
  let bal = opening, debit = 0, credit = 0;
  const entries = rows.rows.map((r) => {
    const s = KIND[r.kind as EntryKind].sign;
    bal += s * r.amount;
    if (s > 0) debit += r.amount; else if (s < 0) credit += r.amount;
    return toEntry(r, bal);
  });
  const balance = round2(all.rows[0].b);
  const custodyOpen = round2(custodies.filter((c) => c.remaining > 0.004).reduce((s, c) => s + c.remaining, 0));
  return {
    party, opening: round2(opening), entries, custodies,
    // available: ما له علينا خارج العهد المفتوحة (يُخصم منه متبقي العهدة)
    totals: { debit: round2(debit), credit: round2(credit), closing: round2(bal), balance, custodyOpen, available: round2(Math.max(0, -(balance - custodyOpen))) },
  };
}

type EntryRow = { party_id: string; custody_id: string | null; kind: EntryKind; amount: string; payment_id: string | null; payroll_entry_id: string | null; entry_date: string; note: string };
async function loadEntry(c: Q, id: string): Promise<EntryRow & { id: string }> {
  const r = isUuid(id) ? (await c.query(`select id, party_id, custody_id, kind, amount, payment_id, payroll_entry_id, entry_date::text, note from party_entries where id = $1 for update`, [id])).rows[0] : null;
  if (!r) throw new HttpError(404, "الحركة غير موجودة (ربما حُذفت)");
  return r;
}
const label = (k: EntryKind, amount: number | string, date: string, note = "") => [KIND[k].label, String(amount), date, note].filter(Boolean).join(" · ");

/** حركة يدوية: استلام منه، سلفة لنا، دفع عنّا، سداد له */
export async function addManualEntry(partyId: string, v: Record<string, unknown>, by: string): Promise<{ label: string }> {
  await getParty(partyId);
  const kind = String(v.kind) as EntryKind;
  if (!MANUAL_KINDS.includes(kind)) throw new HttpError(400, "نوع الحركة غير صحيح");
  const amount = amountOf(v.amount), date = dateOf(v.date), note = clean(v.note, 500);
  const category = kind === "paid_for_us" ? clean(v.category, 100) : "";
  const forEmployee = kind === "paid_for_us" && v.forEmployeeId ? String(v.forEmployeeId) : null;
  if (forEmployee && !isUuid(forEmployee)) throw new HttpError(400, "الموظف غير صحيح");
  await pool.query(
    `insert into party_entries (party_id, kind, amount, entry_date, category, note, for_employee_id, created_by) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [partyId, kind, amount, date, category, note, forEmployee, by]);
  return { label: label(kind, amount, date, [category, note].filter(Boolean).join(" · ")) };
}

/** الحركات القابلة للتعديل هنا (غير المرتبطة بتحصيل أو براتب) */
const EDITABLE: EntryKind[] = [...MANUAL_KINDS, "custody_out", "custody_invoice", "custody_return", "custody_offset"];
export async function updatePartyEntry(id: string, v: Record<string, unknown>, by: string): Promise<{ partyId: string; before: string; after: string }> {
  return withTx(async (c) => {
    const cur = await loadEntry(c, id);
    if (!EDITABLE.includes(cur.kind) || cur.payment_id || cur.payroll_entry_id)
      throw new HttpError(409, cur.kind === "salary_deduction" ? "هذا خصم من الراتب: عدّله من صفحة الرواتب أو احذفه وأعد تسجيله"
        : "هذه الحركة مرتبطة بتحصيل عميل: عدّل التحصيل من صفحة العقد، أو ألغِ التحويل وأعد تسجيله");
    const amount = amountOf(v.amount), date = dateOf(v.date), note = clean(v.note, 500);
    const category = cur.kind === "paid_for_us" ? clean(v.category, 100) : "";
    const supplier = cur.kind === "custody_invoice" ? clean(v.supplier, 200) : "";
    const invNo = cur.kind === "custody_invoice" ? latinDigits(clean(v.invoiceNumber, 60)) : "";
    if (cur.custody_id && ["custody_return", "custody_offset"].includes(cur.kind)) {
      // لا يتجاوز الإرجاع أو الخصم متبقي العهدة (مع هذه الحركة نفسها)
      const rem = await custodyRemaining(c, cur.custody_id);
      if (amount > rem + Number(cur.amount) + 0.004) throw new HttpError(409, `المبلغ أكبر من متبقي العهدة (${round2(rem + Number(cur.amount)).toFixed(2)})`);
    }
    await c.query(
      `update party_entries set amount = $2, entry_date = $3, note = $4, category = $5, supplier = case when $8 then $6 else supplier end,
              invoice_number = case when $8 then $7 else invoice_number end, updated_by = $9, updated_at = now() where id = $1`,
      [id, amount, date, note, category, supplier, invNo, cur.kind === "custody_invoice", by]);
    return { partyId: cur.party_id, before: label(cur.kind, cur.amount, cur.entry_date, cur.note), after: label(cur.kind, amount, date, note) };
  });
}

/**
 * حذف حركة: تحويل المطالبة يُلغى (يُحذف التحصيل فتعود المطالبة على العميل)، وخصم الراتب يُحذف من الرواتب معه،
 * وصرف العهدة الوحيد لا يُحذف وحده (احذف العهدة كاملة).
 */
export async function deletePartyEntry(id: string, actor: Actor): Promise<{ partyId: string; label: string }> {
  const cur = await withTx(async (c) => {
    const e = await loadEntry(c, id);
    if (e.kind === "custody_out" && e.custody_id) {
      const outs = Number((await c.query(`select count(*) n from party_entries where custody_id = $1 and kind = 'custody_out'`, [e.custody_id])).rows[0].n);
      if (outs <= 1) throw new HttpError(409, "هذا صرف العهدة الأساسي. احذف العهدة كاملة بدل ذلك.");
    }
    if (e.kind === "claim_transfer" && e.payment_id) await c.query(`delete from payments where id = $1`, [e.payment_id]);   // يحذف الحركة معه
    else if (!(e.kind === "salary_deduction" && e.payroll_entry_id)) await c.query(`delete from party_entries where id = $1`, [id]);
    return e;
  });
  if (cur.kind === "salary_deduction" && cur.payroll_entry_id) await deletePayrollEntry(cur.payroll_entry_id, actor);   // يحذف الحركة معه (cascade)
  return { partyId: cur.party_id, label: label(cur.kind, cur.amount, cur.entry_date, cur.note) };
}

/* ---------------- العهد ---------------- */
async function custodyRemaining(c: Q, custodyId: string): Promise<number> {
  return round2(Number((await c.query(`select coalesce(sum(${CUSTODY_SQL()}), 0) s from party_entries e where e.custody_id = $1`, [custodyId])).rows[0].s));
}

export async function listCustodies(f: { partyId?: string; openOnly?: boolean }, today: string): Promise<Custody[]> {
  const { rows } = await pool.query(
    `select c.id, c.number, c.party_id, p.name party_name, c.purpose, c.issued_on::text issued_on, c.due_on::text due_on,
            coalesce(sum(e.amount) filter (where e.kind = 'custody_out'), 0)::float8 issued,
            coalesce(sum(e.amount) filter (where ${caseOf("custody")} < 0), 0)::float8 settled,
            coalesce(sum(${CUSTODY_SQL()}), 0)::float8 remaining
       from custodies c join parties p on p.id = c.party_id left join party_entries e on e.custody_id = c.id
      where ($1::uuid is null or c.party_id = $1)
      group by c.id, p.name order by c.issued_on desc, c.number desc`, [f.partyId ?? null]);
  let list: Custody[] = rows.map((r) => ({
    id: r.id, number: r.number, partyId: r.party_id, partyName: r.party_name, purpose: r.purpose, issuedOn: r.issued_on, dueOn: r.due_on,
    issued: round2(r.issued), settled: round2(r.settled), remaining: round2(r.remaining),
    status: custodyStatus(round2(r.remaining), r.due_on, r.settled, today), entries: [],
  }));
  if (f.openOnly) list = list.filter((c) => c.status !== "closed");
  if (f.partyId && list.length) {
    const { rows: es } = await pool.query(`${ENTRY_SELECT}
      where e.custody_id = any($1::uuid[]) order by e.entry_date, e.created_at`, [list.map((c) => c.id)]);
    for (const c of list) c.entries = es.filter((r) => r.custody_id === c.id).map((r) => toEntry(r, 0));
  }
  return list;
}

export async function createCustody(partyId: string, v: Record<string, unknown>, by: string): Promise<{ number: number; label: string }> {
  await getParty(partyId);
  const amount = amountOf(v.amount, "مبلغ العهدة"), issuedOn = dateOf(v.issuedOn, "تاريخ الصرف");
  const dueOn = v.dueOn ? dateOf(v.dueOn, "موعد التصفية") : null;
  if (dueOn && dueOn < issuedOn) throw new HttpError(400, "موعد التصفية قبل تاريخ الصرف");
  const purpose = clean(v.purpose, 300), note = clean(v.note, 500);
  return withTx(async (c) => {
    const cu = (await c.query(`insert into custodies (party_id, purpose, issued_on, due_on, created_by) values ($1,$2,$3,$4,$5) returning id, number`,
      [partyId, purpose, issuedOn, dueOn, by])).rows[0];
    await c.query(`insert into party_entries (party_id, custody_id, kind, amount, entry_date, note, created_by) values ($1,$2,'custody_out',$3,$4,$5,$6)`,
      [partyId, cu.id, amount, issuedOn, note || purpose, by]);
    return { number: cu.number, label: `عهدة رقم ${cu.number} · ${amount}${purpose ? ` · ${purpose}` : ""}` };
  });
}

export async function updateCustody(id: string, v: Record<string, unknown>): Promise<void> {
  if (!isUuid(id)) throw new HttpError(404, "العهدة غير موجودة");
  const purpose = clean(v.purpose, 300), dueOn = v.dueOn ? dateOf(v.dueOn, "موعد التصفية") : null;
  const r = await pool.query(`update custodies set purpose = $2, due_on = $3 where id = $1`, [id, purpose, dueOn]);
  if (!r.rowCount) throw new HttpError(404, "العهدة غير موجودة (ربما حُذفت)");
}

/** حذف العهدة بكل حركاتها (وخصوماتها من الرواتب). فواتير المشتريات المسجلة منها تبقى */
export async function deleteCustody(id: string, actor: Actor): Promise<{ partyId: string; label: string }> {
  if (!isUuid(id)) throw new HttpError(404, "العهدة غير موجودة");
  const cu = (await pool.query(`select party_id, number from custodies where id = $1`, [id])).rows[0];
  if (!cu) throw new HttpError(404, "العهدة غير موجودة (ربما حُذفت)");
  const ded = (await pool.query(`select payroll_entry_id from party_entries where custody_id = $1 and payroll_entry_id is not null`, [id])).rows;
  for (const d of ded) await deletePayrollEntry(d.payroll_entry_id, actor);
  await pool.query(`delete from custodies where id = $1`, [id]);
  return { partyId: cu.party_id, label: `عهدة رقم ${cu.number}` };
}

export type CustodyAction = "topup" | "invoice" | "return" | "deduct" | "offset" | "payout";
/**
 * حركة على العهدة:
 *  topup زيادة · invoice فاتورة تصفية (وتُسجَّل في الفواتير الضريبية إن طُلب) · return إرجاع نقدي ·
 *  deduct خصم من الراتب (حركة «خصم» في الرواتب) · offset خصم مما له علينا · payout صرف ما زاد على العهدة له.
 */
export async function custodyAction(id: string, action: CustodyAction, v: Record<string, unknown>, actor: Actor & { canTax: boolean; canPayroll: boolean }): Promise<{ partyId: string; label: string }> {
  if (!isUuid(id)) throw new HttpError(404, "العهدة غير موجودة");
  const cu = (await pool.query(`select c.id, c.number, c.party_id, p.employee_id, p.name from custodies c join parties p on p.id = c.party_id where c.id = $1`, [id])).rows[0];
  if (!cu) throw new HttpError(404, "العهدة غير موجودة (ربما حُذفت)");
  const amount = amountOf(v.amount), date = dateOf(v.date), note = clean(v.note, 500);
  const remaining = await custodyRemaining(pool, id);
  const tag = `عهدة رقم ${cu.number}`;
  const insert = (c: Q, kind: EntryKind, extra: { payroll?: string; purchase?: string | null; supplier?: string; invNo?: string } = {}) => c.query(
    `insert into party_entries (party_id, custody_id, kind, amount, entry_date, note, payroll_entry_id, purchase_invoice_id, supplier, invoice_number, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [cu.party_id, id, kind, amount, date, note, extra.payroll ?? null, extra.purchase ?? null, extra.supplier ?? "", extra.invNo ?? "", actor.id]);
  const notOver = (what: string) => { if (amount > remaining + 0.004) throw new HttpError(409, `${what} أكبر من متبقي العهدة (${remaining.toFixed(2)})`); };

  switch (action) {
    case "topup":
      await insert(pool, "custody_out");
      return { partyId: cu.party_id, label: `${tag} · زيادة ${amount}` };
    case "invoice": {
      const supplier = clean(v.supplier, 200), invNo = latinDigits(clean(v.invoiceNumber, 60));
      if (!supplier) throw new HttpError(400, "اكتب اسم المورد أو الجهة");
      let purchase: string | null = null;
      if (v.registerTax) {
        if (!actor.canTax) throw new HttpError(403, "تسجيل الفاتورة في الفواتير الضريبية يحتاج صلاحية إضافة فواتير المشتريات");
        const vat = latinDigits(String(v.supplierVat ?? "")).replace(/\s+/g, "");
        const ve = vatError(vat);
        if (ve || !vat) throw new HttpError(400, ve ?? "اكتب الرقم الضريبي للمورد لتسجيلها في الفواتير الضريبية");
        if (!invNo) throw new HttpError(400, "اكتب رقم الفاتورة لتسجيلها في الفواتير الضريبية");
        purchase = (await createPurchaseInvoice({ invoiceNumber: invNo, invoiceDate: date, subtotal: round2(amount / 1.15), notes: tag, supplierName: supplier, supplierVat: vat }, actor.id)).id;
      }
      try { await insert(pool, "custody_invoice", { purchase, supplier, invNo }); } catch (x) {
        if (purchase) await pool.query(`delete from purchase_invoices where id = $1`, [purchase]);
        throw x;
      }
      return { partyId: cu.party_id, label: `${tag} · فاتورة ${supplier} ${invNo} · ${amount}` };
    }
    case "return":
      notOver("المبلغ المُرجَع");
      await insert(pool, "custody_return");
      return { partyId: cu.party_id, label: `${tag} · إرجاع ${amount}` };
    case "deduct": {
      notOver("الخصم");
      if (!actor.canPayroll) throw new HttpError(403, "الخصم من الراتب يحتاج صلاحية إضافة في الرواتب");
      if (!cu.employee_id) throw new HttpError(409, `«${cu.name}» غير مربوط بموظف في الرواتب. اربطه من بيانات الشخص أولاً.`);
      const pe = await addPayrollEntry({ employeeId: cu.employee_id, kind: "deduction", date, amount, hours: null, ratePercent: null, manual: false,
        supportId: null, method: "", note: [`تصفية ${tag}`, note].filter(Boolean).join(" · "), period: null }, actor);
      try { await insert(pool, "salary_deduction", { payroll: pe.id }); } catch (x) {
        await pool.query(`delete from payroll_entries where id = $1`, [pe.id]);
        throw x;
      }
      return { partyId: cu.party_id, label: `${tag} · خصم من الراتب ${amount}` };
    }
    case "offset": {
      notOver("الخصم");
      const st = await partyStatement(cu.party_id, date);
      if (amount > st.totals.available + 0.004)
        throw new HttpError(409, st.totals.available > 0 ? `ما له علينا خارج العهد ${st.totals.available.toFixed(2)} فقط` : "ليس له علينا رصيد يُخصم منه");
      await insert(pool, "custody_offset");
      return { partyId: cu.party_id, label: `${tag} · خصم من رصيده ${amount}` };
    }
    case "payout":
      if (remaining >= -0.004) throw new HttpError(409, "لم يُصرف أكثر من العهدة");
      if (amount > -remaining + 0.004) throw new HttpError(409, `المبلغ أكبر مما له على العهدة (${(-remaining).toFixed(2)})`);
      await insert(pool, "repayment");
      return { partyId: cu.party_id, label: `${tag} · صرف الفرق له ${amount}` };
    default:
      throw new HttpError(400, "الإجراء غير صحيح");
  }
}

/* ---------------- تحويل مطالبة العميل إلى شخص ---------------- */
export const TRANSFER_METHOD = "تحويل ذمة";
/**
 * المطالبة (أو جزء منها) تُسدَّد عن العميل بتحويلها إلى شخص استلم المبلغ: تحصيل على المطالبة بطريقة «تحويل ذمة»
 * وحركة «عليه» على الشخص مرتبطة به. حذف الحركة يلغي التحويل فتعود المطالبة على العميل.
 */
export async function transferClaim(v: Record<string, unknown>, by: string): Promise<{ invoiceNumber: number; party: string; amount: number; contractRootId: string | null }> {
  if (!isUuid(v.invoiceId)) throw new HttpError(404, "المطالبة غير موجودة");
  if (!isUuid(v.partyId)) throw new HttpError(400, "اختر الشخص");
  const amount = amountOf(v.amount), date = dateOf(v.date), note = clean(v.note, 500);
  return withTx(async (c) => {
    const inv = (await c.query(`select id, number, client_id, amount, contract_root_id from invoices where id = $1 for update`, [v.invoiceId])).rows[0];
    if (!inv) throw new HttpError(404, "المطالبة غير موجودة (ربما حُذفت)");
    const party = (await c.query(`select id, name from parties where id = $1 and active`, [v.partyId])).rows[0];
    if (!party) throw new HttpError(400, "الشخص غير موجود أو موقوف");
    const paid = Number((await c.query(`select coalesce(sum(amount), 0) s from payments where invoice_id = $1`, [inv.id])).rows[0].s);
    const room = round2(Number(inv.amount) - paid);
    if (amount > room + 0.004) throw new HttpError(409, `المبلغ أكبر من المتبقي على المطالبة (${room.toFixed(2)})`);
    const pay = (await c.query(
      `insert into payments (invoice_id, client_id, amount, payment_method, reference_number, paid_at, received_by)
       values ($1,$2,$3,$4,$5, ($6::date + time '12:00') at time zone 'Asia/Riyadh', $7) returning id`,
      [inv.id, inv.client_id, amount, TRANSFER_METHOD, party.name.slice(0, 100), date, by])).rows[0];
    await c.query(`insert into party_entries (party_id, kind, amount, entry_date, note, payment_id, created_by) values ($1,'claim_transfer',$2,$3,$4,$5,$6)`,
      [party.id, amount, date, note, pay.id, by]);
    return { invoiceNumber: inv.number, party: party.name, amount, contractRootId: inv.contract_root_id };
  });
}

/** تحصيل نقدي من عميل استلمه شخص (عهدة تحصيل عليه حتى يسلّمه): يُستدعى داخل معاملة تسجيل التحصيل */
export async function linkCollector(c: Q, paymentId: string, partyId: string, amount: number, date: string, by: string) {
  if (!isUuid(partyId)) throw new HttpError(400, "الشخص المستلم غير صحيح");
  const ok = (await c.query(`select 1 from parties where id = $1 and active`, [partyId])).rowCount;
  if (!ok) throw new HttpError(400, "الشخص المستلم غير موجود أو موقوف");
  await c.query(`insert into party_entries (party_id, kind, amount, entry_date, payment_id, created_by) values ($1,'collected',$2,$3,$4,$5)`,
    [partyId, amount, date, paymentId, by]);
}

/* ---------------- التحصيلات ---------------- */
export type CollectionFilter = { from?: string; to?: string; method?: string; collector?: string };
export async function listCollections(f: CollectionFilter): Promise<Collection[]> {
  const { rows } = await pool.query(
    `select p.id, to_char(p.paid_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') d, p.client_id, cl.name client_name, p.amount::float8 amount,
            p.payment_method, p.reference_number, i.number invoice_number, ${userName("p.received_by")} received_by,
            col.id col_id, col.name col_name, tr.id tr_id, tr.name tr_name, doc.id doc_id, doc.serial_number
       from payments p join clients cl on cl.id = p.client_id left join invoices i on i.id = p.invoice_id
       left join lateral (select pa.id, pa.name from party_entries e join parties pa on pa.id = e.party_id where e.payment_id = p.id and e.kind = 'collected' limit 1) col on true
       left join lateral (select pa.id, pa.name from party_entries e join parties pa on pa.id = e.party_id where e.payment_id = p.id and e.kind = 'claim_transfer' limit 1) tr on true
       left join lateral (select id, serial_number from documents where root_id = i.contract_root_id order by (status = 'confirmed') desc, revision desc limit 1) doc on true
      where ($1::date is null or (p.paid_at at time zone 'Asia/Riyadh')::date >= $1::date)
        and ($2::date is null or (p.paid_at at time zone 'Asia/Riyadh')::date <= $2::date)
        and ($3::text is null or p.payment_method = $3)
        and ($4::uuid is null or col.id = $4)
      order by p.paid_at desc limit 2000`,
    [isDate(f.from) ? f.from : null, isDate(f.to) ? f.to : null, f.method || null, isUuid(f.collector) ? f.collector : null]);
  return rows.map((r) => ({
    id: r.id, date: r.d, clientId: r.client_id, clientName: r.client_name, amount: r.amount, method: r.payment_method, reference: r.reference_number,
    invoiceNumber: r.invoice_number, contractDocId: r.doc_id, contractSerial: r.serial_number, receivedBy: r.received_by ?? "",
    collector: r.col_id ? { id: r.col_id, name: r.col_name } : null, transferTo: r.tr_id ? { id: r.tr_id, name: r.tr_name } : null,
  }));
}

/* ---------------- التنبيهات و«راتبي» ---------------- */
/**
 * عهدة فات موعد تصفيتها ولها متبقٍ: إشعار واحد لكل عهدة لمن يملك عرض الحسابات، وللشخص نفسه إن كان موظفاً بحساب.
 * يُستدعى مع ملخص الجرس (استعلام إدراج واحد بلا تكرار).
 */
export async function notifyOverdueCustodies(today: string): Promise<void> {
  await pool.query(
    `with due as (
       select c.id, c.number, c.party_id, p.name, emp.user_id self_user, sum(${CUSTODY_SQL()}) remaining
         from custodies c join parties p on p.id = c.party_id left join payroll_employees emp on emp.id = p.employee_id
         join party_entries e on e.custody_id = c.id
        where c.due_on < $1::date group by c.id, p.name, emp.user_id having sum(${CUSTODY_SQL()}) > 0.004),
     targets as (
       select d.*, u.id user_id, '/finance/accounts/' || d.party_id as href, 'عهدة رقم ' || d.number || ' متأخرة التصفية: ' || d.name || ' · المتبقي ' || to_char(d.remaining, 'FM999,999,990.00') as title
         from due d cross join users u join roles r on r.id = u.role_id where u.active and (r.is_admin or 'accounts.view' = any(r.permissions))
       union
       select d.*, d.self_user, '/my/salary', 'عهدتك رقم ' || d.number || ' فات موعد تصفيتها · المتبقي ' || to_char(d.remaining, 'FM999,999,990.00')
         from due d where d.self_user is not null)
     insert into user_notifications (user_id, kind, ref_id, title, href)
     select t.user_id, 'custody.overdue', t.id, t.title, t.href from targets t
      where not exists (select 1 from user_notifications n where n.user_id = t.user_id and n.kind = 'custody.overdue' and n.ref_id = t.id)
     on conflict (user_id, ref_id) where kind = 'custody.overdue' do nothing`, [today]);
}

/** عهد الموظف نفسه (لصفحة «راتبي») */
export async function selfCustodies(userId: string, today: string): Promise<Custody[]> {
  const p = (await pool.query(`select p.id from parties p join payroll_employees e on e.id = p.employee_id where e.user_id = $1`, [userId])).rows[0];
  return p ? (await listCustodies({ partyId: p.id }, today)).filter((c) => c.status !== "closed") : [];
}

/** موظفو الرواتب الفعّالون (لربط الشخص بموظف، و«دفع عنّا عن موظف») */
export async function employeeChoices(): Promise<{ id: string; name: string }[]> {
  return (await pool.query(`select id, name from payroll_employees where active order by name`)).rows;
}
