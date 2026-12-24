"use client";
import { useMemo, type ReactNode } from "react";
import { PagedDocument, type Item } from "./paged-document";
import { LAYOUT } from "./document-sheet";
import { reportCss } from "./report-items";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { invoicesPhrase, type PurchaseInvoice, type PurchaseTotals } from "@/lib/purchase-types";

/**
 * تقرير الفواتير الضريبية (المشتريات) على الورق الرسمي، بمحرك صفحات A4 نفسه:
 * ملخص (العدد وقبل الضريبة والضريبة والإجمالي) ثم جدول تتكرر رؤوسه في كل صفحة وصف المجموع في آخره.
 * للطباعة فقط (/print/tax-invoices).
 */
const L = ({ children }: { children: ReactNode }) => <span className="ltr">{children}</span>;
const COLS: [string, string?][] = [["#", "7mm"], ["التاريخ", "19mm"], ["رقم الفاتورة", "22mm"], ["المورد"], ["الرقم الضريبي", "30mm"], ["قبل الضريبة", "21mm"], ["الضريبة", "18mm"], ["الإجمالي", "22mm"]];

export function TaxInvoicesSheet({ invoices, totals, filters, generatedOn, letterheadUrl, companyName }: {
  invoices: PurchaseInvoice[]; totals: PurchaseTotals; filters: string; generatedOn: string; letterheadUrl: string | null; companyName: string;
}) {
  const items = useMemo<Item[]>(() => {
    const head: Item = { kind: "block", key: "h", keepWithNext: true, node: (
      <>
        <div className="rp-title">تقرير الفواتير الضريبية (المشتريات والمصروفات)</div>
        <div className="rp-sub">{companyName ? `${companyName} · ` : ""}تاريخ التقرير <L>{slashDate(generatedOn)}</L></div>
        {filters && <div className="rp-filters">{filters}</div>}
        <div className="rp-sum">
          <div><div className="l">عدد الفواتير</div><div className="v"><L>{totals.count}</L></div></div>
          <div><div className="l">المبلغ قبل الضريبة</div><div className="v"><L>{money(totals.subtotal)}</L></div></div>
          <div><div className="l">ضريبة القيمة المضافة (15%)</div><div className="v"><L>{money(totals.vat)}</L></div></div>
          <div><div className="l">الإجمالي شامل الضريبة</div><div className="v"><L>{money(totals.total)}</L></div></div>
        </div>
      </>
    ) };
    if (invoices.length === 0) return [head, { kind: "block", key: "e", node: <p className="rp-note">لا توجد فواتير ضمن هذه المرشحات.</p> }];
    const rows = invoices.map((i, n) => (
      <tr key={i.id}>
        <td className="n">{n + 1}</td>
        <td className="nw"><L>{slashDate(i.invoiceDate)}</L></td>
        <td className="nw"><L>{i.invoiceNumber}</L></td>
        <td className="t wrap">{i.supplierName}</td>
        <td className="nw"><L>{i.supplierVat}</L></td>
        <td className="n">{money(i.subtotal)}</td>
        <td className="n">{money(i.vatAmount)}</td>
        <td className="n">{money(i.total)}</td>
      </tr>
    ));
    rows.push(
      <tr key="tot" className="tot">
        <td colSpan={5} className="t">المجموع ({invoicesPhrase(totals.count)})</td>
        <td className="n">{money(totals.subtotal)}</td><td className="n">{money(totals.vat)}</td><td className="n">{money(totals.total)}</td>
      </tr>,
    );
    const table: Item = {
      kind: "table", key: "list", tableClass: "rp", tailRows: 1,
      colgroup: <colgroup>{COLS.map((c, i) => <col key={i} style={c[1] ? { width: c[1] } : undefined} />)}</colgroup>,
      head: <tr>{COLS.map((c) => <th key={c[0]}>{c[0]}</th>)}</tr>,
      rows,
    };
    return [head, table];
  }, [invoices, totals, filters, generatedOn, companyName]);
  return (
    <PagedDocument items={items} extraCss={reportCss} headerMm={LAYOUT.headerMm} footerMm={LAYOUT.footerMm} sideMm={LAYOUT.sideMm}
      letterheadUrl={letterheadUrl} watermark={false} />
  );
}
