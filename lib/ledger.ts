import { pool, withTx } from "./db";
import { linkCollector } from "./accounts";
import { HttpError } from "./errors";
import { todayRiyadh } from "./dates";

/**
 * السجل المالي للعقد (db/migrations/029_financial_fixes.sql): فواتير العميل (المطالبات) ومقبوضاته (التحصيلات).
 * المدفوع والمتبقي وحالة الفاتورة تُحسب عند القراءة من المقبوضات المرتبطة بها، فلا تُخزَّن ولا تتعارض.
 */
export type InvoiceStatus = "paid" | "partial" | "due" | "overdue";
/** quoteSerial: رقم عرض السعر إن كانت المطالبة عن عرض (لا عن العقد نفسه) */
/** amount = الإجمالي شامل الضريبة (ما يدفعه العميل)، مقسوماً في القاعدة إلى net + vat بنسبة vatRate (ترحيل 058) */
export type Invoice = { id: string; number: number; amount: number; net: number; vat: number; vatRate: number; paid: number; remaining: number; description: string; issuedAt: string; dueDate: string; status: InvoiceStatus; quoteSerial: string | null };
export type LedgerPayment = { id: string; invoiceId: string | null; invoiceNumber: number | null; amount: number; method: string; reference: string; paidAt: string; receivedBy: string };
export type Ledger = { invoices: Invoice[]; payments: LedgerPayment[]; invoiced: number; collected: number; outstanding: number };

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const money = (x: unknown, label: string, min: number) => {
  const n = r2(Number(x));
  if (!Number.isFinite(n) || n < min || n > 99_999_999) throw new HttpError(400, `${label} يجب أن يكون مبلغاً صحيحاً`);
  return n;
};
const text = (x: unknown, max: number, label: string) => {
  const s = typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "";
  if (s.length > max) throw new HttpError(400, `${label} طويل جداً`);
  return s;
};
const dateOrNull = (x: unknown, label: string) => {
  if (x == null || x === "") return null;
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x) || Number.isNaN(Date.parse(x))) throw new HttpError(400, `${label} غير صالح`);
  return x;
};

const statusOf = (amount: number, paid: number, due: string | null, today: string): InvoiceStatus =>
  amount - paid <= 0.004 ? "paid" : due && due < today ? "overdue" : paid > 0.004 ? "partial" : "due";

/** صف في صفحة «المالية»: معه عميله وعقده */
export type FinanceInvoice = Invoice & { clientName: string; contractDocId: string | null; contractSerial: string | null };
export type FinancePayment = LedgerPayment & { clientName: string; contractDocId: string | null; contractSerial: string | null };
export type FinanceSummary = {
  totalInvoices: number; totalPayments: number; totalExternalCosts: number; outstanding: number;
  recentInvoices: FinanceInvoice[]; recentPayments: FinancePayment[];
};

/** صفحة «المالية»: الإجماليات (المطالبات، التحصيلات، التكاليف الخارجية) وأحدث 10 مطالبات و10 تحصيلات */
export async function financeSummary(): Promise<FinanceSummary> {
  const today = todayRiyadh();
  const contract = `left join lateral (select id, serial_number from documents where root_id = i.contract_root_id order by (status = 'confirmed') desc, revision desc limit 1) d on true`;
  const [totals, inv, pay] = await Promise.all([
    pool.query(`select coalesce((select sum(amount) from invoices), 0) as invoices, coalesce((select sum(amount) from payments), 0) as payments,
                       coalesce((select sum(amount) from external_transactions), 0) as external_costs,
                       coalesce((select sum(greatest(0, i.amount - coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id), 0))) from invoices i), 0) as outstanding`),
    pool.query(
      `select i.id, i.number, i.amount, i.net_amount, i.vat_amount, i.vat_rate, i.description, i.issued_at, i.due_date::text as due_date, cl.name as client_name, d.id as doc_id, d.serial_number,
              coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id), 0) as paid,
              (select q.serial_number from documents q where q.root_id = i.quote_root_id order by (q.status = 'confirmed') desc, q.revision desc limit 1) as quote_serial
         from invoices i join clients cl on cl.id = i.client_id ${contract}
        order by i.issued_at desc limit 10`),
    pool.query(
      `select p.id, p.invoice_id, i.number as invoice_number, p.amount, p.payment_method, p.reference_number, p.paid_at, coalesce(u.display_name, '') as received_by,
              cl.name as client_name, d.id as doc_id, d.serial_number
         from payments p join clients cl on cl.id = p.client_id left join invoices i on i.id = p.invoice_id left join users u on u.id = p.received_by ${contract}
        order by p.paid_at desc limit 10`),
  ]);
  const t = totals.rows[0];
  return {
    totalInvoices: Number(t.invoices), totalPayments: Number(t.payments), totalExternalCosts: Number(t.external_costs), outstanding: Number(t.outstanding),
    recentInvoices: inv.rows.map((r): FinanceInvoice => {
      const amount = Number(r.amount), paid = Number(r.paid);
      return { id: r.id, number: r.number, amount, ...vatOf(r), paid, remaining: r2(Math.max(0, amount - paid)), description: r.description, issuedAt: new Date(r.issued_at).toISOString(),
        dueDate: r.due_date ?? "", status: statusOf(amount, paid, r.due_date, today), quoteSerial: r.quote_serial ?? null, clientName: r.client_name, contractDocId: r.doc_id, contractSerial: r.serial_number };
    }),
    recentPayments: pay.rows.map((r): FinancePayment => ({
      id: r.id, invoiceId: r.invoice_id, invoiceNumber: r.invoice_number, amount: Number(r.amount), method: r.payment_method, reference: r.reference_number,
      paidAt: new Date(r.paid_at).toISOString(), receivedBy: r.received_by, clientName: r.client_name, contractDocId: r.doc_id, contractSerial: r.serial_number,
    })),
  };
}

/** حركة في «سجل المعاملات المالية»: كل الجداول المالية في قائمة واحدة */
export type FinanceEntryType = "invoice" | "payment" | "external" | "adjustment";
export type FinanceEntry = {
  id: string; type: FinanceEntryType; date: string;   // ISO
  party: string;          // العميل، أو المورد/المتعاون، أو المندوب
  description: string;
  amount: number;         // للتسوية: موجب زيادة وسالب خصم
  reference: string;      // رقم الفاتورة، أو طريقة الدفع ورقم المرجع، أو نوع الجهة
  contractDocId: string | null; contractSerial: string | null;
};
export const FINANCE_LOG_LIMIT = 1000;

/**
 * سجل المعاملات المالية: المطالبات والتحصيلات والتكاليف الخارجية وتسويات العمولة في استعلام واحد (union all)،
 * بنوع لكل حركة، مرتبة من الأحدث في قاعدة البيانات نفسها. أحدث FINANCE_LOG_LIMIT حركة.
 */
export async function financeLog(): Promise<FinanceEntry[]> {
  const { rows } = await pool.query(
    `with entries as (
       select i.id, 'invoice' as type, i.issued_at as at, cl.name as party, coalesce(nullif(i.description, ''), 'مطالبة') as description,
              i.amount, '#' || i.number as reference, i.contract_root_id as root
         from invoices i join clients cl on cl.id = i.client_id
       union all
       select p.id, 'payment', p.paid_at, cl.name, case when i.number is null then 'دفعة على العميل' else 'تحصيل على الفاتورة #' || i.number end,
              p.amount, concat_ws(' · ', nullif(p.payment_method, ''), nullif(p.reference_number, '')), i.contract_root_id
         from payments p join clients cl on cl.id = p.client_id left join invoices i on i.id = p.invoice_id
       union all
       select t.id, 'external', (t.occurred_on + time '12:00') at time zone 'Asia/Riyadh', e.name, t.description,
              t.amount, case e.kind when 'supplier' then 'مورد' else 'متعاون' end, t.contract_root_id
         from external_transactions t join external_contacts e on e.id = t.contact_id
       union all
       select a.id, 'adjustment', a.created_at, ag.name, a.reason, a.amount, 'تسوية عمولة', a.commission_root_id
         from commission_adjustments a join commissions c on c.root_id = a.commission_root_id join agents ag on ag.id = c.agent_id
     )
     select x.*, d.id as doc_id, d.serial_number
       from entries x
       left join lateral (select id, serial_number from documents where root_id = x.root order by (status = 'confirmed') desc, revision desc limit 1) d on true
      order by x.at desc limit $1`, [FINANCE_LOG_LIMIT]);
  return rows.map((r) => ({
    id: r.id, type: r.type, date: new Date(r.at).toISOString(), party: r.party, description: r.description, amount: Number(r.amount),
    reference: r.reference ?? "", contractDocId: r.doc_id, contractSerial: r.serial_number,
  }));
}

const INVOICE_SELECT = `select i.id, i.number, i.amount, i.net_amount, i.vat_amount, i.vat_rate, i.description, i.issued_at, i.due_date::text as due_date,
              coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id), 0) as paid,
              (select q.serial_number from documents q where q.root_id = i.quote_root_id order by (q.status = 'confirmed') desc, q.revision desc limit 1) as quote_serial
         from invoices i`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- صف SQL
function invoiceOf(r: any, today: string): Invoice {
  const amount = Number(r.amount), paid = Number(r.paid), remaining = r2(Math.max(0, amount - paid));
  return { id: r.id, number: r.number, amount, ...vatOf(r), paid, remaining, description: r.description, issuedAt: new Date(r.issued_at).toISOString(), dueDate: r.due_date ?? "",
    status: statusOf(amount, paid, r.due_date, today), quoteSerial: r.quote_serial ?? null };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- صف SQL
const vatOf = (r: any) => ({ net: Number(r.net_amount), vat: Number(r.vat_amount), vatRate: Number(r.vat_rate) });

/** مطالبات عرض سعر (لصفحة العرض) */
export async function quoteClaims(quoteRoot: string): Promise<Invoice[]> {
  if (!isUuid(quoteRoot)) return [];
  const today = todayRiyadh();
  return (await pool.query(`${INVOICE_SELECT} where i.quote_root_id = $1 order by i.issued_at desc`, [quoteRoot])).rows.map((r) => invoiceOf(r, today));
}

export async function contractLedger(rootId: string): Promise<Ledger> {
  const today = todayRiyadh();
  const [inv, pay] = await Promise.all([
    pool.query(
      `${INVOICE_SELECT} where i.contract_root_id = $1 order by i.issued_at desc`, [rootId]),
    pool.query(
      `select p.id, p.invoice_id, i.number as invoice_number, p.amount, p.payment_method, p.reference_number, p.paid_at, coalesce(u.display_name, '') as received_by
         from payments p left join invoices i on i.id = p.invoice_id left join users u on u.id = p.received_by
        where i.contract_root_id = $1 order by p.paid_at desc`, [rootId]),
  ]);
  const invoices = inv.rows.map((r) => invoiceOf(r, today));
  const payments = pay.rows.map((r): LedgerPayment => ({
    id: r.id, invoiceId: r.invoice_id, invoiceNumber: r.invoice_number, amount: Number(r.amount), method: r.payment_method, reference: r.reference_number,
    paidAt: new Date(r.paid_at).toISOString(), receivedBy: r.received_by,
  }));
  const invoiced = r2(invoices.reduce((t, i) => t + i.amount, 0)), collected = r2(payments.reduce((t, p) => t + p.amount, 0));
  return { invoices, payments, invoiced, collected, outstanding: r2(invoices.reduce((t, i) => t + i.remaining, 0)) };
}

export type ClaimType = "contract" | "quote";

/**
 * مطالبة مالية على عقد أو عرض سعر معتمد. العميل عميل الوثيقة (نسختها الحالية).
 * مطالبة العرض المرتبط بعقد تُسجَّل على العقد أيضاً فتظهر في سجله المالي؛ ومطالبة العقد quote_root_id = null.
 */
export async function createInvoice(i: { claimType: ClaimType; referenceId: string; amount: unknown; description?: unknown; dueDate?: unknown }, by: string): Promise<{ id: string; number: number }> {
  const label = i.claimType === "quote" ? "عرض السعر" : "العقد";
  if (!isUuid(i.referenceId)) throw new HttpError(404, `${label} غير موجود`);
  const doc = (await pool.query(
    `select d.client_id, d.status, qt.contract_root_id as linked from documents d left join quote_tracking qt on qt.root_id = d.root_id
      where d.root_id = $1 and d.doc_type = $2 order by (d.status = 'confirmed') desc, d.revision desc limit 1`, [i.referenceId, i.claimType])).rows[0];
  if (!doc) throw new HttpError(404, `${label} غير موجود`);
  if (i.claimType === "quote" && doc.status !== "confirmed") throw new HttpError(409, "اعتمد عرض السعر أولاً قبل المطالبة به");
  const amount = money(i.amount, "مبلغ المطالبة", 0.01);
  const [contractRoot, quoteRoot] = i.claimType === "quote" ? [doc.linked ?? null, i.referenceId] : [i.referenceId, null];
  return (await pool.query(
    `insert into invoices (client_id, contract_root_id, quote_root_id, amount, description, due_date, created_by) values ($1,$2,$3,$4,$5,$6,$7) returning id, number`,
    [doc.client_id, contractRoot, quoteRoot, amount, text(i.description, 1000, "وصف المطالبة"), dateOrNull(i.dueDate, "تاريخ الاستحقاق"), by])).rows[0];
}

/** مرجع يمكن المطالبة به: قيمته وما طولب به منه والمتبقي (الافتراضي في نافذة المطالبة) */
/**
 * total = المستحق شامل الضريبة (العقد: قيمته × (1 + نسبته)، والعرض: إجماليه)، net = القيمة قبل الضريبة، opening = المسدَّد خارج النظام.
 * remaining = total − opening − ما طولب به (الافتراضي في نافذة المطالبة، وهو مبلغ شامل الضريبة يُقسَّم بنسبة vatRate)
 */
export type ClaimRef = { rootId: string; serial: string | null; title: string; total: number; net: number; vatRate: number; opening: number; claimed: number; remaining: number };
export type ClaimOptions = { contract: ClaimRef | null; quotes: ClaimRef[] };

/**
 * خيارات نافذة المطالبة: من صفحة عقد = العقد وعروضه المعتمدة المرتبطة به؛ ومن صفحة عرض = العرض وعقده المرتبط (إن وُجد).
 * مطالبات العقد = مطالباته هو (لا مطالبات عروضه). كل المبالغ شاملة الضريبة.
 */
export async function claimOptions(from: { contract?: string; quote?: string }): Promise<ClaimOptions> {
  let contractRoot = from.contract && isUuid(from.contract) ? from.contract : null;
  let quoteRoots: string[] = [];
  if (from.quote && isUuid(from.quote)) {
    quoteRoots = [from.quote];
    contractRoot = (await pool.query(`select contract_root_id from quote_tracking where root_id = $1`, [from.quote])).rows[0]?.contract_root_id ?? null;
  } else if (contractRoot) {
    quoteRoots = (await pool.query(`select root_id from quote_tracking where contract_root_id = $1`, [contractRoot])).rows.map((r) => r.root_id);
  }
  // المستحق: العقد قيمته بلا ضريبة × (1 + نسبته) كما في contract_balances، والعرض إجماليه شامل الضريبة (تُحسب للمسودة أيضاً)
  const current = (tracking: string) => `select distinct on (d.root_id) d.root_id, d.serial_number, d.title, d.subtotal, d.vat_rate, d.status,
                    case when d.doc_type = 'contract' then round(d.subtotal * (1 + d.vat_rate / 100), 2) else d.total end as billable,
                    coalesce((select t.opening_paid from ${tracking} t where t.root_id = d.root_id), 0) as opening
               from documents d where d.root_id = any($1::uuid[]) and d.doc_type = $2
              order by d.root_id, (d.status = 'confirmed') desc, d.revision desc`;
  const [c, q] = await Promise.all([
    contractRoot ? pool.query(current("contract_tracking"), [[contractRoot], "contract"]) : null,
    quoteRoots.length ? pool.query(current("quote_tracking"), [quoteRoots, "quote"]) : null,
  ]);
  const claimedOf = async (sql: string, id: string) => r2(Number((await pool.query(`select coalesce(sum(amount), 0) n from invoices where ${sql}`, [id])).rows[0].n));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- صف SQL
  const ref = (r: any, claimed: number): ClaimRef => ({
    rootId: r.root_id, serial: r.serial_number, title: r.title, total: Number(r.billable), net: Number(r.subtotal), vatRate: Number(r.vat_rate),
    opening: Number(r.opening), claimed, remaining: r2(Math.max(0, Number(r.billable) - Number(r.opening) - claimed)),
  });
  const cr = c?.rows[0];
  return {
    contract: cr ? ref(cr, await claimedOf(`contract_root_id = $1 and quote_root_id is null`, cr.root_id)) : null,
    // العروض المعتمدة فقط تُطالَب
    quotes: await Promise.all((q?.rows ?? []).filter((r) => r.status === "confirmed").map(async (r) => ref(r, await claimedOf(`quote_root_id = $1`, r.root_id)))),
  };
}

/** تحصيل على فاتورة: لا يتجاوز المتبقي منها (قفل الفاتورة يمنع تحصيلين متزامنين يتجاوزانه) */
/** collectorPartyId: شخص استلم المبلغ نقداً من العميل (يصير عليه «تحصيل من عميل» حتى يسلّمه) */
export async function recordPayment(i: { invoiceId: string; amount: unknown; method?: unknown; reference?: unknown; paidAt?: unknown; collectorPartyId?: unknown }, by: string): Promise<void> {
  if (!isUuid(i.invoiceId)) throw new HttpError(404, "الفاتورة غير موجودة");
  const amount = money(i.amount, "مبلغ التحصيل", 0.01);
  const paidOn = dateOrNull(i.paidAt, "تاريخ التحصيل");
  await withTx(async (c) => {
    const inv = (await c.query(`select id, client_id, amount from invoices where id = $1 for update`, [i.invoiceId])).rows[0];
    if (!inv) throw new HttpError(404, "الفاتورة غير موجودة (ربما حُذفت)");
    const paid = Number((await c.query(`select coalesce(sum(amount), 0) s from payments where invoice_id = $1`, [i.invoiceId])).rows[0].s);
    const remaining = r2(Number(inv.amount) - paid);
    if (amount > remaining + 0.004) throw new HttpError(409, `المبلغ أكبر من المتبقي على الفاتورة (${remaining.toFixed(2)})`);
    const pay = (await c.query(
      `insert into payments (invoice_id, client_id, amount, payment_method, reference_number, paid_at, received_by)
       values ($1,$2,$3,$4,$5, coalesce(($6::date + time '12:00') at time zone 'Asia/Riyadh', now()), $7)
       returning id, to_char(paid_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') d`,
      [i.invoiceId, inv.client_id, amount, text(i.method, 50, "طريقة الدفع"), text(i.reference, 100, "رقم المرجع"), paidOn, by])).rows[0];
    if (i.collectorPartyId) await linkCollector(c, pay.id, String(i.collectorPartyId), amount, pay.d, by);
  });
}

/** حذف فاتورة سُجّلت خطأً: لا تُحذف وعليها تحصيلات (احذفها أولاً) */
export async function deleteInvoice(id: string): Promise<{ number: number; contractRootId: string | null }> {
  if (!isUuid(id)) throw new HttpError(404, "الفاتورة غير موجودة");
  if (Number((await pool.query(`select count(*) n from payments where invoice_id = $1`, [id])).rows[0].n) > 0)
    throw new HttpError(409, "على الفاتورة تحصيلات مسجلة. احذف التحصيلات أولاً.");
  const r = (await pool.query(`delete from invoices where id = $1 returning number, contract_root_id`, [id])).rows[0];
  if (!r) throw new HttpError(404, "الفاتورة غير موجودة (ربما حُذفت)");
  return { number: r.number, contractRootId: r.contract_root_id };
}
export async function deletePayment(id: string): Promise<{ amount: number; invoiceId: string | null }> {
  if (!isUuid(id)) throw new HttpError(404, "التحصيل غير موجود");
  const r = (await pool.query(`delete from payments where id = $1 returning amount, invoice_id`, [id])).rows[0];
  if (!r) throw new HttpError(404, "التحصيل غير موجود (ربما حُذف)");
  return { amount: Number(r.amount), invoiceId: r.invoice_id };
}

/**
 * تعديل مطالبة مسجلة (المبلغ والبيان وتاريخ الاستحقاق): لا يقل المبلغ عن المحصَّل منها.
 * يعيد وصفها قبل وبعد لسجل العمليات.
 */
export async function updateInvoice(id: string, i: { amount: unknown; description?: unknown; dueDate?: unknown }): Promise<{ number: number; contractRootId: string | null; before: string; after: string }> {
  if (!isUuid(id)) throw new HttpError(404, "المطالبة غير موجودة");
  const amount = money(i.amount, "مبلغ المطالبة", 0.01);
  const description = text(i.description, 1000, "وصف المطالبة"), due = dateOrNull(i.dueDate, "تاريخ الاستحقاق");
  if (!due) throw new HttpError(400, "حدد آخر موعد للسداد");
  return withTx(async (c) => {
    const cur = (await c.query(`select number, contract_root_id, amount, description, to_char(due_date, 'YYYY-MM-DD') due from invoices where id = $1 for update`, [id])).rows[0];
    if (!cur) throw new HttpError(404, "المطالبة غير موجودة (ربما حُذفت)");
    const paid = r2(Number((await c.query(`select coalesce(sum(amount), 0) s from payments where invoice_id = $1`, [id])).rows[0].s));
    if (amount < paid - 0.004) throw new HttpError(409, `المبلغ أقل من المحصَّل من المطالبة (${paid.toFixed(2)}). عدّل التحصيلات أولاً.`);
    await c.query(`update invoices set amount = $2, description = $3, due_date = $4 where id = $1`, [id, amount, description, due]);
    const d = (a: unknown, desc: string, du: string | null) => [String(a), desc, du ? `تستحق ${du}` : ""].filter(Boolean).join(" · ");
    return { number: cur.number, contractRootId: cur.contract_root_id, before: d(Number(cur.amount), cur.description, cur.due), after: d(amount, description, due) };
  });
}

/** تعديل تحصيل مسجّل (المبلغ والطريقة والمرجع والتاريخ): لا يتجاوز المتبقي من مطالبته */
export async function updatePayment(id: string, i: { amount: unknown; method?: unknown; reference?: unknown; paidAt?: unknown }): Promise<{ invoiceId: string | null; before: string; after: string }> {
  if (!isUuid(id)) throw new HttpError(404, "التحصيل غير موجود");
  const amount = money(i.amount, "مبلغ التحصيل", 0.01);
  const method = text(i.method, 50, "طريقة الدفع"), reference = text(i.reference, 100, "رقم المرجع"), paidOn = dateOrNull(i.paidAt, "تاريخ التحصيل");
  return withTx(async (c) => {
    const cur = (await c.query(
      `select invoice_id, amount, payment_method, reference_number, to_char(paid_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') d from payments where id = $1 for update`, [id])).rows[0];
    if (!cur) throw new HttpError(404, "التحصيل غير موجود (ربما حُذف)");
    if (cur.invoice_id) {
      const inv = (await c.query(`select amount from invoices where id = $1 for update`, [cur.invoice_id])).rows[0];
      const others = Number((await c.query(`select coalesce(sum(amount), 0) s from payments where invoice_id = $1 and id <> $2`, [cur.invoice_id, id])).rows[0].s);
      const room = r2(Number(inv.amount) - others);
      if (amount > room + 0.004) throw new HttpError(409, `المبلغ أكبر من المتبقي على المطالبة (${room.toFixed(2)})`);
    }
    await c.query(
      `update payments set amount = $2, payment_method = $3, reference_number = $4,
              paid_at = case when $5::date is null then paid_at else ($5::date + time '12:00') at time zone 'Asia/Riyadh' end where id = $1`,
      [id, amount, method, reference, paidOn]);
    // حركة الشخص المرتبطة بالتحصيل (تحويل مطالبة أو تحصيل استلمه) تتبع مبلغه وتاريخه
    await c.query(`update party_entries set amount = $2, entry_date = coalesce($3::date, entry_date), updated_at = now() where payment_id = $1`, [id, amount, paidOn]);
    const d = (a: unknown, m: string, ref: string, on: string | null) => [String(a), m, ref ? `مرجع ${ref}` : "", on ?? ""].filter(Boolean).join(" · ");
    return { invoiceId: cur.invoice_id, before: d(Number(cur.amount), cur.payment_method, cur.reference_number, cur.d), after: d(amount, method, reference, paidOn ?? cur.d) };
  });
}
