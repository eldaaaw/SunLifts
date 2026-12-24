import { pool } from "./db";
import { toDateStr } from "./dates";
import { getAgentSummaries } from "./agents";
import { QUOTE_STATUSES, quoteApprovalRate, type ContractState, type PaymentStatus, type QuoteStatus } from "./tracking-labels";

const num = (v: unknown) => Number(v ?? 0);
type CV = { count: number; value: number };

export type Dashboard = {
  year: number;
  years: number[];
  contracts: CV;                                          // عقود معتمدة أُصدرت في السنة، بلا الملغاة (قبل الضريبة)
  cancelledInYear: CV;
  quotes: { count: number; value: number; withVat: number };
  active: CV;                                             // عقود فعّالة لم تنتهِ مدتها
  months: { month: number; contracts: number; contractsValue: number; quotes: number; quotesValue: number }[];
  expiring: { id: string; serial: string; client: string; endDate: string; daysLeft: number }[];
  commissions: { total: number; paid: number; balance: number; agentsWithBalance: number };
  /** الوضع الحالي لكل العقود المعتمدة (كل السنوات) */
  states: Record<ContractState, CV>;
  /** بلا الملغاة (contract_balances). value = قيمة العقود قبل الضريبة؛ outstanding = المتبقي شامل الضريبة (نفسه في «المالية») */
  payments: Record<PaymentStatus, CV> & { outstanding: number };
  /** عروض أسعار السنة حسب حالتها (value قبل الضريبة، withVat شامل الضريبة) */
  quoteStatuses: Record<QuoteStatus, { count: number; value: number; withVat: number }>;
  /** نسبة التعميد = المعمَّد ÷ (المُرسَل + المعمَّد + المرفوض)، وnull إن لم يُرسَل شيء */
  approvalRate: number | null;
  /** عقود السنة حسب نشاط المنشأة (من حقل «نشاط المنشأة» في العقد) */
  activities: { name: string; count: number; value: number }[];
};

/**
 * كل الأرقام من النسخ المعتمدة الحالية فقط (status='confirmed')، فلا تُحسب المسودات
 * ولا النسخ القديمة بعد المراجعة. ويُنسب العقد إلى شهر/سنة إصداره الأول (root).
 * العقود الملغاة تُستثنى من القيم والعدّادات وتُعرض منفصلة.
 */
export async function getDashboard(year: number, today: string): Promise<Dashboard> {
  const base = `from documents d join documents r on r.id = d.root_id
                left join contract_tracking t on t.root_id = d.root_id
                where d.status = 'confirmed' and (d.doc_type <> 'contract' or coalesce(t.state, 'active') <> 'cancelled')`;

  const [months, cancelled, active, expiring, yearsQ, agents, status, acts, qst] = await Promise.all([
    pool.query(
      `select d.doc_type::text as t, extract(month from r.issue_date)::int as m, count(*)::int as n,
              coalesce(sum(d.subtotal),0) as sub, coalesce(sum(d.total),0) as tot
         ${base} and extract(year from r.issue_date) = $1 group by 1, 2`, [year]),
    pool.query(
      `select count(*)::int as n, coalesce(sum(d.subtotal),0) as v
         from documents d join documents r on r.id = d.root_id join contract_tracking t on t.root_id = d.root_id
        where d.status = 'confirmed' and d.doc_type = 'contract' and t.state = 'cancelled' and extract(year from r.issue_date) = $1`, [year]),
    pool.query(
      `select count(*)::int as n, coalesce(sum(d.subtotal),0) as v ${base} and d.doc_type = 'contract'
          and coalesce(t.state, 'active') = 'active' and nullif(d.meta->>'endDate','')::date >= $1::date`, [today]),
    pool.query(
      `select d.id, d.serial_number, c.name as client, nullif(d.meta->>'endDate','')::date as end_date,
              (nullif(d.meta->>'endDate','')::date - $1::date)::int as days_left
         from documents d join clients c on c.id = d.client_id left join contract_tracking t on t.root_id = d.root_id
        where d.status = 'confirmed' and d.doc_type = 'contract' and coalesce(t.state, 'active') <> 'cancelled'
          and nullif(d.meta->>'endDate','')::date between $1::date and ($1::date + 60)
        order by 5, d.serial_number`, [today]),
    pool.query(`select distinct extract(year from r.issue_date)::int as y from documents d join documents r on r.id = d.root_id where d.status = 'confirmed' order by 1 desc`),
    getAgentSummaries(),
    pool.query(
      // الحالة والمتبقي من السجل المالي (contract_balances): المصدر نفسه لصفحة «المالية»، فيتطابق المتبقي فيهما
      `select state, payment as pay, count(*)::int as n, coalesce(sum(value_net),0) as v, coalesce(sum(outstanding),0) as o
         from contract_balances group by 1, 2`),
    pool.query(
      `select lower(btrim(d.meta->'attachments'->>'activity')) as name, count(*)::int as n, coalesce(sum(d.subtotal),0) as v
         ${base} and d.doc_type = 'contract' and extract(year from r.issue_date) = $1
          and btrim(coalesce(d.meta->'attachments'->>'activity','')) <> ''
        group by 1 order by 2 desc, 3 desc limit 6`, [year]),
    pool.query(
      `select coalesce(qt.status, 'prepared') as status, count(*)::int as n, coalesce(sum(d.subtotal),0) as v, coalesce(sum(d.total),0) as t
         from documents d join documents r on r.id = d.root_id left join quote_tracking qt on qt.root_id = d.root_id
        where d.status = 'confirmed' and d.doc_type = 'quote' and extract(year from r.issue_date) = $1 group by 1`, [year]),
  ]);

  const quoteStatuses = Object.fromEntries(QUOTE_STATUSES.map((k) => [k, { count: 0, value: 0, withVat: 0 }])) as Dashboard["quoteStatuses"];
  for (const r of qst.rows as { status: QuoteStatus; n: number; v: string; t: string }[]) { quoteStatuses[r.status].count = r.n; quoteStatuses[r.status].value = num(r.v); quoteStatuses[r.status].withVat = num(r.t); }

  const grid = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, contracts: 0, contractsValue: 0, quotes: 0, quotesValue: 0 }));
  let cC = 0, cV = 0, qC = 0, qV = 0, qT = 0;
  for (const r of months.rows) {
    const g = grid[r.m - 1];
    if (r.t === "contract") { g.contracts = r.n; g.contractsValue = num(r.sub); cC += r.n; cV += num(r.sub); }
    else { g.quotes = r.n; g.quotesValue = num(r.sub); qC += r.n; qV += num(r.sub); qT += num(r.tot); }
  }

  const states: Dashboard["states"] = { active: { count: 0, value: 0 }, pending: { count: 0, value: 0 }, cancelled: { count: 0, value: 0 } };
  const payments: Dashboard["payments"] = { paid: { count: 0, value: 0 }, partial: { count: 0, value: 0 }, unpaid: { count: 0, value: 0 }, outstanding: 0 };
  for (const r of status.rows as { state: ContractState; pay: PaymentStatus; n: number; v: string; o: string }[]) {
    states[r.state].count += r.n; states[r.state].value += num(r.v);
    if (r.state !== "cancelled") { payments[r.pay].count += r.n; payments[r.pay].value += num(r.v); payments.outstanding += num(r.o); }
  }
  payments.outstanding = Math.round(payments.outstanding * 100) / 100;

  const total = agents.reduce((s, a) => s + a.commissionTotal, 0), paid = agents.reduce((s, a) => s + a.paidTotal, 0);
  const years = (yearsQ.rows as { y: number }[]).map((r) => r.y);
  if (!years.includes(year)) years.unshift(year);

  return {
    year, years: [...new Set(years)].sort((a, b) => b - a),
    contracts: { count: cC, value: cV }, cancelledInYear: { count: cancelled.rows[0].n, value: num(cancelled.rows[0].v) },
    quotes: { count: qC, value: qV, withVat: qT },
    active: { count: active.rows[0].n, value: num(active.rows[0].v) },
    quoteStatuses, approvalRate: quoteApprovalRate(quoteStatuses),
    months: grid,
    expiring: (expiring.rows as { id: string; serial_number: string; client: string; end_date: unknown; days_left: number }[]).map((r) => ({ id: r.id, serial: r.serial_number, client: r.client, endDate: toDateStr(r.end_date), daysLeft: r.days_left })),
    commissions: { total, paid, balance: Math.round((total - paid) * 100) / 100, agentsWithBalance: agents.filter((a) => a.balance > 0.004).length },
    states, payments,
    activities: (acts.rows as { name: string; n: number; v: string | number }[]).map((r) => ({ name: r.name, count: r.n, value: num(r.v) })),
  };
}
