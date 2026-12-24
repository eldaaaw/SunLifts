"use client";
import { useMemo, type ReactNode } from "react";
import { PagedDocument, type Item } from "./paged-document";
import { LAYOUT } from "./document-sheet";
import { reportCss } from "./report-items";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { ENTRY_LABEL, grossSalary, hoursText, isCredit, monthLabel, type Employee, type PayrollEntry } from "@/lib/payroll-types";

/** كشف حساب موظف على الورق الرسمي (للطباعة فقط: /print/payroll/[id]) */
const L = ({ children }: { children: ReactNode }) => <span className="ltr">{children}</span>;
const COLS: [string, string?][] = [["التاريخ", "19mm"], ["البيان"], ["التفاصيل", "42mm"], ["له", "22mm"], ["عليه", "22mm"], ["الرصيد", "24mm"]];
const details = (e: PayrollEntry) => e.kind === "overtime"
  ? `${hoursText(e.hours)} × ${e.ratePercent}%${e.manual ? " (مبلغ يدوي)" : ""}`
  : e.kind === "salary" && e.period ? `راتب ${monthLabel(e.period)}` : e.kind === "payment" ? e.method : "";

export function PayrollStatementSheet({ employee, opening, entries, totals, period, generatedOn, letterheadUrl, companyName }: {
  employee: Employee; opening: number; entries: PayrollEntry[];
  totals: { credited: number; debited: number; closing: number; paid: number; overtimeHours: number };
  period: string; generatedOn: string; letterheadUrl: string | null; companyName: string;
}) {
  const items = useMemo<Item[]>(() => {
    const head: Item = { kind: "block", key: "h", keepWithNext: true, node: (
      <>
        <div className="rp-title">كشف حساب موظف</div>
        <div className="rp-sub">{companyName ? `${companyName} · ` : ""}تاريخ الكشف <L>{slashDate(generatedOn)}</L></div>
        <div className="rp-filters">{employee.name}{employee.jobTitle ? ` · ${employee.jobTitle}` : ""} · {period}</div>
        <div className="rp-sum">
          <div><div className="l">إجمالي الراتب الشهري</div><div className="v"><L>{money(grossSalary(employee))}</L></div><div className="s">الأساسي <L>{money(employee.baseSalary)}</L></div></div>
          <div><div className="l">المستحقات في الفترة</div><div className="v"><L>{money(totals.credited)}</L></div>{totals.overtimeHours > 0 && <div className="s">إضافي {hoursText(totals.overtimeHours)}</div>}</div>
          <div><div className="l">المصروف والمخصوم</div><div className="v"><L>{money(totals.debited)}</L></div><div className="s">منها صرف <L>{money(totals.paid)}</L></div></div>
          <div><div className="l">الرصيد المتبقي</div><div className="v"><L>{money(totals.closing)}</L></div></div>
        </div>
      </>
    ) };
    const rows: ReactNode[] = [
      <tr key="open"><td className="nw">—</td><td className="t">الرصيد الافتتاحي</td><td /><td /><td /><td className="n">{money(opening)}</td></tr>,
      ...entries.map((e) => (
        <tr key={e.id}>
          <td className="nw"><L>{slashDate(e.date)}</L></td>
          <td className="t wrap">{ENTRY_LABEL[e.kind]}{e.note ? ` - ${e.note}` : ""}</td>
          <td className="t wrap">{details(e)}</td>
          <td className="n">{isCredit(e.kind) ? money(e.amount) : ""}</td>
          <td className="n">{isCredit(e.kind) ? "" : money(e.amount)}</td>
          <td className="n">{money(e.balance)}</td>
        </tr>
      )),
      <tr key="tot" className="tot"><td colSpan={3} className="t">المجموع</td><td className="n">{money(totals.credited)}</td><td className="n">{money(totals.debited)}</td><td className="n">{money(totals.closing)}</td></tr>,
    ];
    const table: Item = {
      kind: "table", key: "list", tableClass: "rp", tailRows: 1,
      colgroup: <colgroup>{COLS.map((c, i) => <col key={i} style={c[1] ? { width: c[1] } : undefined} />)}</colgroup>,
      head: <tr>{COLS.map((c) => <th key={c[0]}>{c[0]}</th>)}</tr>,
      rows,
    };
    const sign: Item = { kind: "block", key: "s", node: (
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10mm", marginTop: "10mm", fontSize: "10pt" }}>
        <div>توقيع الموظف: ............................</div><div>المحاسب: ............................</div>
      </div>
    ) };
    return [head, table, sign];
  }, [employee, opening, entries, totals, period, generatedOn, companyName]);
  return <PagedDocument items={items} extraCss={reportCss} headerMm={LAYOUT.headerMm} footerMm={LAYOUT.footerMm} sideMm={LAYOUT.sideMm} letterheadUrl={letterheadUrl} watermark={false} />;
}
