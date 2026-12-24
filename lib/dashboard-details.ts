import { pool } from "./db";
import { toDateStr } from "./dates";
import { getAgentSummaries } from "./agents";
import { money } from "./totals";
import type { Perm } from "./permissions";
import { CONTRACT_STATES, PAYMENT_LABEL, QUOTE_LABEL, QUOTE_STATUSES, STATE_LABEL, type ContractState, type PaymentStatus, type QuoteStatus } from "./tracking-labels";
import { CSTATE_COLOR, OTHER_COLOR, PAY_COLOR, QSTATUS, SECTOR_COLORS } from "./dashboard-palette";
import { gregorianLabel, hijriLabel } from "./support-shift";
import { upcomingSupports } from "./civil-defense";

/** تفاصيل بطاقات ملخص الأعمال ومخططاتها، تُحمَّل عند فتح نافذة البطاقة فقط */
export const DETAIL_KINDS = ["contracts", "quotes", "active", "commissions", "support", "payments", "states", "quoteStatuses", "activities"] as const;
export type DetailKind = (typeof DETAIL_KINDS)[number];
export const isDetailKind = (v: unknown): v is DetailKind => (DETAIL_KINDS as readonly string[]).includes(String(v));

/** الأرقام في اللوحة متاحة لكل من يراها، أما القوائم بأسماء العملاء فلمن يملك صلاحية قسمها */
export const DETAIL_PERM: Record<DetailKind, Perm> = {
  contracts: "contracts.view", active: "contracts.view", payments: "contracts.view", states: "contracts.view", activities: "contracts.view", support: "contracts.view",
  quotes: "quotes.view", quoteStatuses: "quotes.view",
  commissions: "agents.view",
};

/** قسم ملخص الأعمال الذي تتبعه كل تفاصيل (كبطاقتها في اللوحة)، فوق صلاحية بياناتها؛ المساندة تشغيلية بلا قسم */
export const DETAIL_SECTION: Partial<Record<DetailKind, Perm>> = {
  contracts: "dashboard.financial", quotes: "dashboard.financial", active: "dashboard.financial", commissions: "dashboard.financial",
  payments: "dashboard.charts", states: "dashboard.charts", activities: "dashboard.charts", quoteStatuses: "dashboard.charts",
};

export type DetailRow = { id: string; title: string; subtitle: string; value?: number; badge?: { label: string; color: string }; href?: string };
export type DetailGroup = { key: string; label: string; color?: string; href?: string; total?: number; rows: DetailRow[] };

const num = (v: unknown) => Number(v ?? 0);
const sum = (rows: DetailRow[]) => rows.reduce((t, r) => t + (r.value ?? 0), 0);

type ContractRow = { id: string; serial: string; client: string; value: number; state: ContractState; pay: PaymentStatus; activity: string; year: number; endDate: string };
type QuoteRow = { id: string; serial: string; client: string; withVat: number; status: QuoteStatus };

// نفس شروط getDashboard: النسخة المعتمدة الحالية فقط، والسنة من تاريخ الإصدار الأول
async function contractRows(): Promise<ContractRow[]> {
  const { rows } = await pool.query<{ id: string; serial_number: string; client: string; v: string; state: ContractState; pay: PaymentStatus; activity: string; y: number; end_date: Date | null }>(
    `select d.id, d.serial_number, coalesce(c.name, '') as client, coalesce(d.subtotal, 0) as v,
            coalesce(t.state, 'active') as state, coalesce(b.payment, 'unpaid') as pay,
            lower(btrim(coalesce(d.meta->'attachments'->>'activity', ''))) as activity,
            extract(year from r.issue_date)::int as y, nullif(d.meta->>'endDate','')::date as end_date
       from documents d join documents r on r.id = d.root_id
       left join clients c on c.id = d.client_id left join contract_tracking t on t.root_id = d.root_id
       left join contract_balances b on b.root_id = d.root_id
      where d.status = 'confirmed' and d.doc_type = 'contract'
      order by r.issue_date desc, d.serial_number desc`);
  return rows.map((r) => ({ id: r.id, serial: r.serial_number, client: r.client, value: num(r.v), state: r.state, pay: r.pay, activity: r.activity, year: r.y, endDate: r.end_date ? toDateStr(r.end_date) : "" }));
}

async function quoteRows(year: number): Promise<QuoteRow[]> {
  const { rows } = await pool.query<{ id: string; serial_number: string; client: string; t: string; status: QuoteStatus }>(
    `select d.id, d.serial_number, coalesce(c.name, '') as client, coalesce(d.total, 0) as t, coalesce(qt.status, 'prepared') as status
       from documents d join documents r on r.id = d.root_id
       left join clients c on c.id = d.client_id left join quote_tracking qt on qt.root_id = d.root_id
      where d.status = 'confirmed' and d.doc_type = 'quote' and extract(year from r.issue_date) = $1
      order by r.issue_date desc, d.serial_number desc`, [year]);
  return rows.map((r) => ({ id: r.id, serial: r.serial_number, client: r.client, withVat: num(r.t), status: r.status }));
}

const contractRow = (c: ContractRow, subtitle = c.serial, badge?: DetailRow["badge"]): DetailRow =>
  ({ id: c.id, title: c.client || c.serial, subtitle, value: c.value, badge, href: `/documents/${c.id}` });
const quoteRow = (q: QuoteRow, badge?: DetailRow["badge"]): DetailRow =>
  ({ id: q.id, title: q.client || q.serial, subtitle: q.serial, value: q.withVat, badge, href: `/documents/${q.id}` });
const group = (g: Omit<DetailGroup, "total">): DetailGroup => ({ ...g, total: sum(g.rows) });

export async function getDashboardDetail(kind: DetailKind, year: number, today: string): Promise<DetailGroup[]> {
  switch (kind) {
    case "contracts": {
      const rows = (await contractRows()).filter((c) => c.year === year && c.state !== "cancelled");
      return [group({ key: "all", label: `عقود ${year} المعتمدة`, href: "/contracts", rows: rows.map((c) => contractRow(c, c.serial, { label: STATE_LABEL[c.state], color: CSTATE_COLOR[c.state] })) })];
    }
    case "active": {
      const rows = (await contractRows())
        .filter((c) => c.state === "active" && c.endDate && c.endDate >= today)
        .sort((a, b) => a.endDate.localeCompare(b.endDate));
      return [group({ key: "active", label: "سارية اليوم، الأقرب انتهاءً أولاً", color: CSTATE_COLOR.active, href: "/contracts?cstate=active", rows: rows.map((c) => contractRow(c, `${c.serial} · ينتهي ${c.endDate}`)) })];
    }
    case "payments": {
      // ما يحتاج متابعة أولاً: غير المسدَّد ثم المسدَّد جزئياً ثم المسدَّد
      const rows = (await contractRows()).filter((c) => c.state !== "cancelled");
      return (["unpaid", "partial", "paid"] as const).map((k) =>
        group({ key: k, label: PAYMENT_LABEL[k], color: PAY_COLOR[k], href: `/contracts?pay=${k}`, rows: rows.filter((c) => c.pay === k).map((c) => contractRow(c)) }));
    }
    case "states": {
      const rows = await contractRows();
      return CONTRACT_STATES.map((k) =>
        group({ key: k, label: STATE_LABEL[k], color: CSTATE_COLOR[k], href: `/contracts?cstate=${k}`, rows: rows.filter((c) => c.state === k).map((c) => contractRow(c)) }));
    }
    case "activities": {
      // نفس تجميع الحلقة: أكثر أربعة أنشطة بألوانها، والباقي في «أخرى»
      const rows = (await contractRows()).filter((c) => c.year === year && c.state !== "cancelled" && c.activity);
      const byName = new Map<string, ContractRow[]>();
      for (const c of rows) byName.set(c.activity, [...(byName.get(c.activity) ?? []), c]);
      const value = (list: ContractRow[]) => list.reduce((t, c) => t + c.value, 0);
      const sorted = [...byName.entries()].sort((a, b) => b[1].length - a[1].length || value(b[1]) - value(a[1]));
      const top = sorted.slice(0, SECTOR_COLORS.length).map(([name, list], i) => group({ key: name, label: name, color: SECTOR_COLORS[i], rows: list.map((c) => contractRow(c)) }));
      const rest = sorted.slice(SECTOR_COLORS.length).flatMap(([name, list]) => list.map((c) => contractRow(c, `${c.serial} · ${name}`)));
      return rest.length ? [...top, group({ key: "other", label: "أخرى", color: OTHER_COLOR, rows: rest })] : top;
    }
    case "quotes": {
      const rows = await quoteRows(year);
      return [group({ key: "all", label: `عروض ${year} شاملة الضريبة`, href: "/quotes", rows: rows.map((q) => quoteRow(q, { label: QSTATUS[q.status].short, color: QSTATUS[q.status].color })) })];
    }
    case "quoteStatuses": {
      const rows = await quoteRows(year);
      return QUOTE_STATUSES.map((k) =>
        group({ key: k, label: QUOTE_LABEL[k], color: QSTATUS[k].color, href: `/quotes?qstatus=${k}`, rows: rows.filter((q) => q.status === k).map((q) => quoteRow(q)) }));
    }
    case "commissions": {
      // الرصيد المستحق أولاً، ثم من سُلّم كامل عمولته
      const agents = (await getAgentSummaries()).filter((a) => a.commissionTotal > 0 || a.paidTotal > 0);
      const row = (a: (typeof agents)[number]): DetailRow => ({
        id: a.id, title: a.name, subtitle: `${a.contracts} ${a.contracts === 1 ? "عقد" : "عقود"} · الإجمالي ${money(a.commissionTotal)} · المُسلّم ${money(a.paidTotal)}`,
        value: Math.max(0, a.balance), href: `/agents/${a.id}`,
      });
      return [
        group({ key: "due", label: "رصيد محفوظ", color: PAY_COLOR.partial, href: "/agents", rows: agents.filter((a) => a.balance > 0.004).sort((a, b) => b.balance - a.balance).map(row) }),
        group({ key: "settled", label: "مُسلَّمة بالكامل", color: PAY_COLOR.paid, rows: agents.filter((a) => a.balance <= 0.004).map(row) }),
      ];
    }
    case "support":
      return [group({
        key: "scheduled", label: "مواعيد المساندة القادمة", href: "/civil-defense",
        rows: (await upcomingSupports(today)).map((s) => ({ id: s.id, title: s.agent, subtitle: `${hijriLabel(s.iso)} · ${gregorianLabel(s.iso)}`, value: Number(s.amount) })),
      })];
  }
}
