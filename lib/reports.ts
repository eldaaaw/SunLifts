import { pool } from "./db";
import { listAllDocuments, type ArchiveFilters, type ArchiveRow } from "./archive";
import { getAgentSummaries, getAllCommissionLines, type AgentSummary, type CommissionLine } from "./agents";
import { getDashboard, type Dashboard } from "./dashboard";
import { LIVE_VISIT, visitStats } from "./visits";
import { inspectionStats, type InspectionStats } from "./inspections";
import type { VisitStats } from "./visit-types";
import type { Ticket } from "./tickets";
import { yearTickets } from "./tickets-db";
import { listSupports, type Support } from "./civil-defense";
import { parseReportOpts, SECTION_PERM } from "./report-options";
import { filtersFromParams } from "./list-filters";
import { todayRiyadh, slashDate } from "./dates";
import { CONTRACT_STATES, PAYMENT_LABEL, PAYMENT_STATUSES, QUOTE_LABEL, QUOTE_PAYMENT_LABEL, QUOTE_STATUSES, STATE_LABEL, quoteApprovalRate, type ContractState, type PaymentStatus, type QuoteStatus } from "./tracking-labels";

export type ReportKind = "contracts" | "quotes" | "agents" | "overview";
export const REPORT_KINDS: ReportKind[] = ["contracts", "quotes", "agents", "overview"];
export const isReportKind = (v: string): v is ReportKind => (REPORT_KINDS as string[]).includes(v);

type Meta = { title: string; filters: string[]; generatedOn: string; /** اسم المنشأة في رأس التقرير (من صفحة الطباعة) */ companyName?: string };
type CV = { count: number; value: number };

export type ContractsReport = Meta & {
  kind: "contracts"; rows: ArchiveRow[];
  summary: { count: number; total: number; payments: Record<PaymentStatus, CV>; states: Record<ContractState, CV>; outstanding: number; excludedDrafts: number };
};
export type QuotesReport = Meta & {
  kind: "quotes"; rows: ArchiveRow[];
  summary: { count: number; total: number; statuses: Record<QuoteStatus, CV>; approvalRate: number | null; excludedDrafts: number };
};
export type AgentsReport = Meta & { kind: "agents"; agents: AgentSummary[]; lines: CommissionLine[]; totals: { commission: number; paid: number; balance: number } };
/** الزيارات الدورية لكل شهر من السنة (بتاريخ الموعد). متأخرة = ما زالت مجدولة وموعدها قبل اليوم */
export type VisitMonth = { month: number; total: number; clear: number; notes: number; missed: number; overdue: number; upcoming: number };
/** المعاينات لكل شهر من السنة (بموعدها، أو تاريخ إنشائها إن لم يُحدد موعد) */
export type InspectionMonth = { month: number; total: number; scheduled: number; done: number; accepted: number; rejected: number; converted: number };
export type OverviewOps = {
  visits: { months: VisitMonth[]; now: VisitStats | null } | null;
  inspections: { months: InspectionMonth[]; reasons: { reason: string; n: number }[]; now: InspectionStats | null } | null;
  /** مساندة الدفاع المدني في سنة التقرير (بتاريخ المناوبة) */
  supports: Support[] | null;
  /** بلاغات سنة التقرير (بتاريخ البلاغ في الرياض) */
  tickets: Ticket[] | null;
};
/** dash = أرقام ملخص الأعمال، ولا تُحسب إن لم يُطلب منها قسم. now = وضع اليوم، للسنة الحالية فقط */
export type OverviewReport = Meta & { kind: "overview"; year: number; dash: Dashboard | null } & OverviewOps;
export type ReportData = ContractsReport | QuotesReport | AgentsReport | OverviewReport;

const PAY_KEY_LABEL: Record<string, string> = { paid: "تم السداد", unpaid: "لم يتم السداد", scheduled: "مجدول السداد", partial: "مسدَّد جزئياً" };
const STATE_FILTER = { official: "معتمدة", draft: "مسودة", revising: "مراجعة قيد التحرير" } as const;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function filterLines(f: ArchiveFilters, agentName?: string): string[] {
  const out: string[] = [];
  if (agentName) out.push(`المندوب: ${agentName}`);
  if (f.q) out.push(`بحث: «${f.q}»`);
  if (f.state) out.push(`الحالة: ${STATE_FILTER[f.state]}`);
  if (f.from || f.to) out.push(`الفترة: ${f.from ? `من ${slashDate(f.from)}` : ""} ${f.to ? `إلى ${slashDate(f.to)}` : ""}`.trim());
  if (f.pay) out.push(`حالة السداد: ${PAYMENT_LABEL[f.pay]}`);
  if (f.cstate) out.push(`حالة العقد: ${STATE_LABEL[f.cstate]}`);
  if (f.qstatus) out.push(`حالة العرض: ${QUOTE_LABEL[f.qstatus]}`);
  if (f.qpay) out.push(`حالة الدفع: ${QUOTE_PAYMENT_LABEL[f.qpay]}`);
  if (f.payIn) out.push(`السداد: ${f.payIn.map((k) => PAY_KEY_LABEL[k] ?? k).join("، ")}`);
  if (f.stateIn) out.push(`حالة العقد: ${f.stateIn.map((k) => STATE_LABEL[k]).join("، ")}`);
  if (f.qstatusIn) out.push(`حالة العرض: ${f.qstatusIn.map((k) => QUOTE_LABEL[k]).join("، ")}`);
  if (f.qpayIn) out.push(`حالة الدفع: ${f.qpayIn.map((k) => QUOTE_PAYMENT_LABEL[k]).join("، ")}`);
  return out;
}

/** يبني بيانات التقرير من معاملات الرابط نفسها المستخدمة في القوائم (فيطابق التقرير ما تراه على الشاشة) */
export async function buildReport(kind: ReportKind, params: Record<string, string | undefined>): Promise<ReportData> {
  const generatedOn = todayRiyadh();
  const get = (k: string) => params[k];

  if (kind === "contracts") {
    const f = filtersFromParams("contract", get);
    const rows = await listAllDocuments(f);
    const agentName = f.agent ? rows.find((r) => r.agentId === f.agent)?.agentName || (await pool.query(`select name from agents where id = $1`, [f.agent])).rows[0]?.name : undefined;
    const payments = Object.fromEntries(PAYMENT_STATUSES.map((k) => [k, { count: 0, value: 0 }])) as Record<PaymentStatus, CV>;
    const states = Object.fromEntries(CONTRACT_STATES.map((k) => [k, { count: 0, value: 0 }])) as Record<ContractState, CV>;
    let count = 0, total = 0, excludedDrafts = 0, outstanding = 0;
    for (const r of rows) {
      if (r.state === "draft") { excludedDrafts++; continue; }               // المسودة لم تُعتمد: لا تدخل المجاميع
      states[r.contractState ?? "active"].count++; states[r.contractState ?? "active"].value += r.total;
      if (r.contractState === "cancelled") continue;                           // الملغي لا يدخل القيمة والسداد
      count++; total += r.total;
      const p = r.payment ?? "unpaid"; payments[p].count++; payments[p].value += r.total;
      outstanding += r.outstanding ?? 0;                                       // من السجل المالي (شامل الضريبة)
    }
    return { kind, title: "تقرير العقود", filters: filterLines(f, agentName), generatedOn, rows,
      summary: { count, total: round2(total), payments, states, outstanding: round2(outstanding), excludedDrafts } };
  }

  if (kind === "quotes") {
    const f = filtersFromParams("quote", get);
    const rows = await listAllDocuments(f);
    const statuses = Object.fromEntries(QUOTE_STATUSES.map((k) => [k, { count: 0, value: 0 }])) as Record<QuoteStatus, CV>;
    let count = 0, total = 0, excludedDrafts = 0;
    for (const r of rows) {
      if (r.state === "draft") { excludedDrafts++; continue; }
      count++; total += r.total; const s = r.quoteStatus ?? "prepared"; statuses[s].count++; statuses[s].value += r.total;
    }
    return { kind, title: "تقرير عروض الأسعار", filters: filterLines(f), generatedOn, rows,
      summary: { count, total: round2(total), statuses, approvalRate: quoteApprovalRate(statuses), excludedDrafts } };
  }

  if (kind === "agents") {
    const [agents, lines] = await Promise.all([getAgentSummaries(), getAllCommissionLines()]);
    const commission = agents.reduce((s, a) => s + a.commissionTotal, 0), paid = agents.reduce((s, a) => s + a.paidTotal, 0);
    return { kind, title: "تقرير المناديب والعمولات", filters: [], generatedOn, agents, lines, totals: { commission: round2(commission), paid: round2(paid), balance: round2(commission - paid) } };
  }

  const y = Number(params.year);
  const year = Number.isInteger(y) && y > 2000 && y < 2200 ? y : Number(generatedOn.slice(0, 4));
  const { sec } = parseReportOpts("overview", params.sec);
  const perm = SECTION_PERM.overview ?? {};
  const needDash = [...sec].some((k) => perm[k]?.startsWith("dashboard."));
  const current = year === Number(generatedOn.slice(0, 4));
  const [dash, visits, inspections] = await Promise.all([
    needDash ? getDashboard(year, generatedOn) : null,
    sec.has("visits") ? yearVisits(year, generatedOn, current) : null,
    sec.has("inspections") ? yearInspections(year, generatedOn, current) : null,
  ]);
  // البلاغات المسجَّلة في سنة التقرير (بتوقيت الرياض)
  const tickets = sec.has("tickets")
    ? await yearTickets(year)
    : null;
  const supports = sec.has("supports") ? (await listSupports()).filter((s) => s.iso.startsWith(`${year}-`)) : null;
  return { kind: "overview", title: "تقرير حالة المنشأة", filters: [`السنة: ${year}`], generatedOn, year, dash, visits, inspections, supports, tickets };
}


async function yearVisits(year: number, today: string, current: boolean): Promise<NonNullable<OverviewOps["visits"]>> {
  const [{ rows }, now] = await Promise.all([pool.query(
    `select extract(month from scheduled_date)::int as month, count(*)::int as total,
            count(*) filter (where status = 'completed_clear')::int as clear,
            count(*) filter (where status = 'completed_notes')::int as notes,
            count(*) filter (where status = 'not_completed')::int as missed,
            count(*) filter (where status = 'scheduled' and scheduled_date < $2::date)::int as overdue,
            count(*) filter (where status = 'scheduled' and scheduled_date >= $2::date)::int as upcoming
       from monthly_visits v
      where extract(year from scheduled_date) = $1 and ${LIVE_VISIT}
      group by 1 order by 1`, [year, today]),
    current ? visitStats() : null]);
  return { months: rows, now };
}

async function yearInspections(year: number, today: string, current: boolean): Promise<NonNullable<OverviewOps["inspections"]>> {
  const inYear = `extract(year from (coalesce(scheduled_at, created_at) at time zone 'Asia/Riyadh')) = $1`;
  const [{ rows }, reasons, now] = await Promise.all([
    pool.query(
      `select extract(month from (coalesce(scheduled_at, created_at) at time zone 'Asia/Riyadh'))::int as month, count(*)::int as total,
              count(*) filter (where status = 'scheduled')::int as scheduled, count(*) filter (where status = 'done')::int as done,
              count(*) filter (where status = 'accepted')::int as accepted, count(*) filter (where status = 'rejected')::int as rejected,
              count(*) filter (where contract_root_id is not null)::int as converted
         from inspections where ${inYear} group by 1 order by 1`, [year]),
    pool.query(
      `select data->>'rejectReason' as reason, count(*)::int as n from inspections
        where ${inYear} and status = 'rejected' and coalesce(data->>'rejectReason', '') <> ''
        group by 1 order by n desc, 1 limit 5`, [year]),
    current ? inspectionStats(today) : null]);
  return { months: rows, reasons: reasons.rows, now };
}
