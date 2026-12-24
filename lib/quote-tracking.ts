import { pool, withTx, type Queryable } from "./db";
import { HttpError } from "./errors";
import { toDateStr } from "./dates";
import { balanceOf } from "./balances";
import { DEFAULT_QUOTE_TRACKING, isQuotePayment, isQuoteStatus, type QuotePayment, type QuoteStatus, type QuoteTracking } from "./tracking-labels";

const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** غياب الصف = القيم الافتراضية (معدّ، بلا عقد مرتبط). حالة الدفع والرصيد محسوبان من السجل المالي (quote_balances، ترحيل 058) */
export async function getQuoteTracking(rootId: string, q: Queryable = pool): Promise<QuoteTracking> {
  const [{ rows }, bal] = await Promise.all([
    q.query(`select status, note, contract_root_id, status_changed_at, executed_at from quote_tracking where root_id = $1`, [rootId]),
    q.query(`select * from quote_balances where root_id = $1`, [rootId]),
  ]);
  const r = rows[0], balance = bal.rows[0] ? balanceOf(bal.rows[0]) : null;
  const base: QuoteTracking = r
    ? { ...DEFAULT_QUOTE_TRACKING, status: r.status, note: r.note ?? "", contractRootId: r.contract_root_id ?? "", statusChangedAt: iso(r.status_changed_at), executedAt: iso(r.executed_at) }
    : { ...DEFAULT_QUOTE_TRACKING };
  return { ...base, balance, payment: balance?.payment ?? "unpaid" };
}

/** يُستدعى من حفظ المسودة (داخل معاملتها) ومن واجهة العرض المعتمد. الحقل غير المرسَل يبقى كما هو؛ contractRootId:"" يفكّ الربط.
 *  حالة الدفع لا تُكتب هنا: محسوبة من السجل المالي (quote_balances، ترحيل 058) */
export async function upsertQuoteTracking(q: Queryable, rootId: string, t: Partial<{ status: QuoteStatus; note: string; contractRootId: string | null }>) {
  const doc = (await q.query(`select doc_type from documents where id = $1 for update`, [rootId])).rows[0];
  if (!doc) throw new HttpError(404, "عرض السعر غير موجود");
  if (doc.doc_type !== "quote") throw new HttpError(400, "حالة العرض لعروض الأسعار فقط");
  if (t.status !== undefined && !isQuoteStatus(t.status)) throw new HttpError(400, "حالة العرض غير صالحة");

  let contract: string | null | undefined = undefined;           // undefined = لا تغيير
  if (t.contractRootId !== undefined) {
    contract = t.contractRootId ? t.contractRootId : null;
    if (contract) {
      if (!UUID.test(contract)) throw new HttpError(400, "معرّف العقد غير صالح");
      const c = (await q.query(`select 1 from documents where id = $1 and doc_type = 'contract' and root_id = id`, [contract])).rows[0];
      if (!c) throw new HttpError(404, "العقد المراد الربط به غير موجود");
    }
    const visit=(await q.query('select contract_root_id from monthly_visits where quote_root_id=$1',[rootId])).rows[0];
    if(visit && visit.contract_root_id!==contract) throw new HttpError(400,'عرض الزيارة مرتبط بعقدها ولا يمكن فصل الارتباط');
  }
  const note = t.note === undefined ? undefined : t.note.trim().slice(0, 500);

  const existing = (await q.query(`select status, note, contract_root_id, executed_at from quote_tracking where root_id = $1`, [rootId])).rows[0];
  const next = {
    status: t.status ?? existing?.status ?? "prepared",
    note: note ?? existing?.note ?? null,
    contract: contract === undefined ? existing?.contract_root_id ?? null : contract,
  };
  const changed = !existing || existing.status !== next.status;      // تاريخ تغيّر الحالة يتحدّث عند تغيّرها فقط
  if (next.status === "executed" && !(await q.query("select 1 from documents where root_id=$1 and status='confirmed'", [rootId])).rows.length)
    throw new HttpError(400, "تنفيذ الأعمال يتطلب عرضاً معتمداً وتم تعميده");
  const executed = next.status === "executed" ? existing?.executed_at ?? new Date() : null;
  await q.query(
    `insert into quote_tracking (root_id, status, note, contract_root_id, executed_at) values ($1,$2,$3,$4,$6)
     on conflict (root_id) do update set status = excluded.status, note = excluded.note, contract_root_id = excluded.contract_root_id,
       executed_at = excluded.executed_at,
       status_changed_at = case when $5::boolean then now() else quote_tracking.status_changed_at end, updated_at = now()`,
    [rootId, next.status, next.note || null, next.contract, changed, executed]
  );
}
export const setQuoteTracking = (rootId: string, t: Parameters<typeof upsertQuoteTracking>[2]) => withTx((c) => upsertQuoteTracking(c, rootId, t));

export type LinkedQuote = { rootId: string; docId: string; serial: string | null; title: string; clientName: string; total: number; date: string; official: boolean; status: QuoteStatus; payment: QuotePayment; statusChangedAt: string | null };

/** عروض الأسعار المرتبطة بعقد (النسخة الحالية لكل عرض) */
export async function linkedQuotes(contractRootId: string): Promise<LinkedQuote[]> {
  const { rows } = await pool.query(
    `with agg as (
       select root_id, max(revision) as max_rev, max(revision) filter (where status = 'confirmed') as official_rev
         from documents where doc_type = 'quote' group by root_id)
     select a.root_id, sd.id as doc_id, sd.serial_number, sd.title, sd.total, sd.issue_date, (a.official_rev is not null) as official,
            qt.status, qb.payment as payment_status, qt.status_changed_at, cl.name as client_name
       from quote_tracking qt
       left join quote_balances qb on qb.root_id = qt.root_id
       join agg a on a.root_id = qt.root_id
       join documents sd on sd.root_id = a.root_id and sd.revision = coalesce(a.official_rev, a.max_rev)
       join clients cl on cl.id = sd.client_id
      where qt.contract_root_id = $1
      order by sd.issue_date desc, sd.serial_number desc nulls last`, [contractRootId]);
  type Row = { root_id: string; doc_id: string; serial_number: string | null; title: string; client_name: string; total: string | number; issue_date: unknown;
    official: boolean; status: QuoteStatus; payment_status: string | null; status_changed_at: unknown };
  return rows.map((r: Row) => ({
    rootId: r.root_id, docId: r.doc_id, serial: r.serial_number, title: r.title, clientName: r.client_name, total: Number(r.total),
    date: toDateStr(r.issue_date), official: r.official, status: r.status, payment: isQuotePayment(r.payment_status) ? r.payment_status : "unpaid", statusChangedAt: iso(r.status_changed_at),
  }));
}

export type ContractOption = { rootId: string; docId: string; serial: string | null; legacy: string | null; title: string; date: string };

/** عقود عميل معيّن (للربط): النسخة الحالية لكل عقد، غير الملغاة أولاً */
export async function contractsOfClient(clientId: string): Promise<ContractOption[]> {
  const { rows } = await pool.query(
    `with agg as (
       select root_id, max(revision) as max_rev, max(revision) filter (where status = 'confirmed') as official_rev
         from documents where doc_type = 'contract' group by root_id)
     select a.root_id, sd.id as doc_id, sd.serial_number, sd.legacy_contract_number, sd.title, rd.issue_date
       from agg a
       join documents sd on sd.root_id = a.root_id and sd.revision = coalesce(a.official_rev, a.max_rev)
       join documents rd on rd.id = a.root_id
       left join contract_tracking t on t.root_id = a.root_id
      where sd.client_id = $1
      order by (coalesce(t.state, 'active') = 'cancelled'), rd.issue_date desc`, [clientId]);
  type Row = { root_id: string; doc_id: string; serial_number: string | null; legacy_contract_number: string | null; title: string; issue_date: unknown };
  return rows.map((r: Row) => ({ rootId: r.root_id, docId: r.doc_id, serial: r.serial_number, legacy: r.legacy_contract_number ?? null, title: r.title, date: toDateStr(r.issue_date) }));
}

/** العقد المرتبط بعرض: رقمه الحالي ومعرّف نسخته الحالية (لعرض الرابط) */
export async function getLinkedContract(contractRootId: string): Promise<{ docId: string; serial: string | null; clientName: string } | null> {
  const { rows } = await pool.query(
    `select sd.id as doc_id, sd.serial_number, cl.name as client_name
       from documents sd join clients cl on cl.id = sd.client_id
      where sd.root_id = $1 and sd.doc_type = 'contract'
      order by (sd.status = 'confirmed') desc, sd.revision desc limit 1`, [contractRootId]);
  return rows[0] ? { docId: rows[0].doc_id, serial: rows[0].serial_number, clientName: rows[0].client_name } : null;
}
