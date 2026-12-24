import { pool } from "./db";

/**
 * لوحة «المالية»: الإيرادات المؤكدة والمحصّل والمتبقي والعروض النشطة، وأحدث الحركات المالية.
 * كل المجاميع تُحسب في PostgreSQL بنوع numeric (لا كسور عائمة)، ولا تُحوَّل إلى Number إلا للعرض.
 *
 * التعريفات (من contract_balances وquote_balances، ترحيل 058؛ المصدر نفسه للوحة الملخص والتقارير والتنبيهات):
 *  - الإيرادات المؤكدة: المستحق شامل الضريبة للعقود المعتمدة غير الملغاة (قيمتها × (1 + نسبتها)) والعروض المعمَّدة أو المنفَّذة
 *    (إجماليها)، على أساس واحد؛ ومعه المجموع قبل الضريبة (confirmedNet) منفصلاً.
 *  - المحصّل: كل ما قُبض من العملاء (جدول payments)؛ والمحصّل على المؤكد: ما قُبض على مطالباتها بلا قصّ.
 *  - المسدَّد خارج النظام: الأرصدة الافتتاحية والاستثناءات الموثَّقة (opening_paid).
 *  - المتبقي: لكل عقد أو عرض مؤكد المستحق − (المقبوض + المسدَّد خارج النظام)، لا يقل عن صفر.
 *  - الرصيد الدائن: ما زاد على المستحق (دفعات زائدة) يظهر منفصلاً، ولا يُخصم من متبقي غيره.
 *  - العروض النشطة: عروض بحالة «معدّ» أو «مرسل» لم يُبتّ فيها بعد (بالمراجعة المعتمدة إن وُجدت، وإلا آخر مسودة)، شاملة الضريبة.
 */
export type FinanceKpis = {
  confirmed: number; confirmedNet: number;
  contracts: number; contractsNet: number; contractsCount: number;
  quotes: number; quotesNet: number; quotesCount: number;
  collected: number; collectedOnConfirmed: number; settledOutside: number;
  outstanding: number; outstandingCount: number; contractsOutstanding: number; quotesOutstanding: number;
  credit: number; creditCount: number;
  pipeline: number; pipelineCount: number;
};
export type FinanceActivityKind = "contract" | "quote" | "payment";
export type FinanceActivity = {
  key: string; kind: FinanceActivityKind; at: string;        // ISO
  docId: string | null; serial: string | null; clientName: string; amount: number;
  /** للتحصيل: نوع ما حُصِّل عليه (عقد أو عرض)، أو null لدفعة غير مرتبطة بمطالبة */
  refType: "contract" | "quote" | null;
};

const CONFIRMED = `
  with conf as (
    select 'contract' as doc_type, value_net, billable, received, opening_paid, outstanding, credit from contract_balances where state <> 'cancelled'
    union all
    select 'quote', value_net, billable, received, opening_paid, outstanding, credit from quote_balances where quote_status in ('approved', 'executed')
  )
  select coalesce(sum(billable) filter (where doc_type = 'contract'), 0)::text as contracts, coalesce(sum(value_net) filter (where doc_type = 'contract'), 0)::text as contracts_net,
         count(*) filter (where doc_type = 'contract')::int as n_contracts,
         coalesce(sum(billable) filter (where doc_type = 'quote'), 0)::text as quotes, coalesce(sum(value_net) filter (where doc_type = 'quote'), 0)::text as quotes_net,
         count(*) filter (where doc_type = 'quote')::int as n_quotes,
         coalesce(sum(billable), 0)::text as confirmed, coalesce(sum(value_net), 0)::text as confirmed_net,
         coalesce(sum(outstanding), 0)::text as outstanding, count(*) filter (where outstanding > 0)::int as n_outstanding,
         coalesce(sum(outstanding) filter (where doc_type = 'contract'), 0)::text as contracts_outstanding,
         coalesce(sum(outstanding) filter (where doc_type = 'quote'), 0)::text as quotes_outstanding,
         coalesce(sum(credit), 0)::text as credit, count(*) filter (where credit > 0)::int as n_credit,
         coalesce(sum(received), 0)::text as collected_on_confirmed, coalesce(sum(opening_paid), 0)::text as settled_outside
    from conf`;

const PIPELINE = `
  select coalesce(sum(d.total), 0)::text as pipeline, count(*)::int as n
    from (select distinct on (root_id) root_id, total from documents where doc_type = 'quote'
           order by root_id, (status = 'confirmed') desc, revision desc) d
    left join quote_tracking q on q.root_id = d.root_id
   where coalesce(q.status, 'prepared') in ('prepared', 'sent')`;

export async function financeKpis(): Promise<FinanceKpis> {
  const [c, p, paid] = await Promise.all([
    pool.query(CONFIRMED), pool.query(PIPELINE),
    pool.query(`select coalesce(sum(amount), 0)::text as n from payments`),
  ]);
  const r = c.rows[0], n = Number;
  return {
    confirmed: n(r.confirmed), confirmedNet: n(r.confirmed_net),
    contracts: n(r.contracts), contractsNet: n(r.contracts_net), contractsCount: r.n_contracts,
    quotes: n(r.quotes), quotesNet: n(r.quotes_net), quotesCount: r.n_quotes,
    collected: n(paid.rows[0].n), collectedOnConfirmed: n(r.collected_on_confirmed), settledOutside: n(r.settled_outside),
    outstanding: n(r.outstanding), outstandingCount: r.n_outstanding,
    contractsOutstanding: n(r.contracts_outstanding), quotesOutstanding: n(r.quotes_outstanding),
    credit: n(r.credit), creditCount: r.n_credit,
    pipeline: n(p.rows[0].pipeline), pipelineCount: p.rows[0].n,
  };
}

/**
 * أحدث الحركات المالية في قائمة واحدة (union all مرتبة في القاعدة): اعتماد عقد جديد (أول اعتماد لسلسلته، بقيمته الحالية)،
 * وتعميد عرض أو تنفيذه (وقت تغيّر حالته)، وتحصيل من عميل.
 */
export async function financeActivity(limit = 5): Promise<FinanceActivity[]> {
  const current = (root: string) => `left join lateral (select id, serial_number, total from documents where root_id = ${root}
                                       order by (status = 'confirmed') desc, revision desc limit 1) cur on true`;
  const { rows } = await pool.query(
    `select * from (
       select 'contract:' || s.root_id as key, 'contract' as kind, s.at, cur.id as doc_id, cur.serial_number, cl.name as client_name, cur.total::text as amount, null as ref_type
         from (select root_id, min(confirmed_at) as at from documents where doc_type = 'contract' and confirmed_at is not null group by root_id) s
         ${current("s.root_id")}
         join documents d0 on d0.id = cur.id join clients cl on cl.id = d0.client_id
       union all
       select 'quote:' || q.root_id, 'quote', coalesce(q.status_changed_at, q.updated_at), cur.id, cur.serial_number, cl.name, cur.total::text, null
         from quote_tracking q
         ${current("q.root_id")}
         join documents d0 on d0.id = cur.id join clients cl on cl.id = d0.client_id
        where q.status in ('approved', 'executed')
       union all
       select 'payment:' || p.id, 'payment', p.paid_at, cur.id, cur.serial_number, cl.name, p.amount::text,
              case when i.quote_root_id is not null then 'quote' when i.contract_root_id is not null then 'contract' end
         from payments p join clients cl on cl.id = p.client_id
         left join invoices i on i.id = p.invoice_id
         ${current("coalesce(i.quote_root_id, i.contract_root_id)")}
     ) x
     where x.at is not null
     order by x.at desc limit $1`, [limit]);
  return rows.map((r) => ({
    key: r.key, kind: r.kind, at: new Date(r.at).toISOString(), docId: r.doc_id ?? null, serial: r.serial_number ?? null,
    clientName: r.client_name, amount: Number(r.amount), refType: r.ref_type ?? null,
  }));
}
