"use client";
import { useMemo, type ReactNode } from "react";
import { PagedDocument, type Item } from "./paged-document";
import { LAYOUT } from "./document-sheet";
import { reportCss } from "./report-items";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { AGING_BUCKETS, BUCKET_LABEL } from "@/lib/aging-types";
import type { ClientStatement } from "@/lib/aging";

/** كشف حساب عميل: البنود المفتوحة وأعمارها وضريبتها وبيانات السداد (للطباعة فقط: /print/statement/[clientId]) */
const L = ({ children }: { children: ReactNode }) => <span className="ltr">{children}</span>;
const cols = (w: (string | null)[]) => <colgroup>{w.map((x, i) => <col key={i} style={x ? { width: x } : undefined} />)}</colgroup>;
const date = (d: string | null) => (d ? <L>{slashDate(d)}</L> : "—");

export function ClientStatementSheet({ st, company: co, generatedOn, letterheadUrl, portal = false }: {
  portal?: boolean; st: ClientStatement; generatedOn: string; letterheadUrl: string | null;
  company: { name: string; vatNumber: string; crNumber: string; beneficiary: string; bank: string; iban: string };
}) {
  const items = useMemo<Item[]>(() => {
    const title = (key: string, text: string): Item => ({ kind: "block", key, keepWithNext: true, node: <div className="rp-h">{text}</div> });
    return [
      { kind: "block", key: "h", node: (
        <>
          <div className="rp-title">كشف حساب عميل</div>
          <div className="rp-sub">{co.name} · الرقم الضريبي <L>{co.vatNumber}</L> · السجل التجاري <L>{co.crNumber}</L></div>
          <div className="rp-sub">تاريخ الكشف <L>{slashDate(generatedOn)}</L></div>
          <div className="rp-h">السادة / {st.client.name}</div>
          {(st.client.vatNumber || st.client.phone || st.client.address) && (
            <div className="rp-note" style={{ marginTop: 0 }}>
              {st.client.vatNumber && <>الرقم الضريبي <L>{st.client.vatNumber}</L>&ensp;</>}{st.client.phone && <>الجوال <L>{st.client.phone}</L>&ensp;</>}{st.client.address}
            </div>
          )}
          <div className="rp-sum" style={{ gridTemplateColumns: "repeat(2,1fr)" }}>
            <div><div className="l">إجمالي المستحق شامل الضريبة</div><div className="v"><L>{money(st.total)}</L></div></div>
            <div><div className="l">منه متأخر عن موعده</div><div className="v"><L>{money(st.overdue)}</L></div></div>
          </div>
        </>
      ) },
      title("t1", "البنود المفتوحة"),
      { kind: "table", key: "lines", tableClass: "rp", tailRows: 1, colgroup: cols([null, "30mm", "20mm", "20mm", "15mm", "23mm", "20mm", "24mm"]),
        head: <tr>{["الوثيقة", "المطالبة", "الإصدار", "الاستحقاق", "التأخير (يوم)", "قبل الضريبة", "الضريبة", "المبلغ"].map((h) => <th key={h}>{h}</th>)}</tr>,
        rows: [
          ...st.lines.map((l, i) => (
            <tr key={i}><td className="nw"><L>{l.serial}</L></td><td className="nw">{l.claim ? <L>{l.claim}</L> : "لم تصدر به مطالبة"}</td><td className="nw">{date(l.issuedOn)}</td><td className="nw">{date(l.dueOn)}</td>
              <td className="n">{l.daysOverdue || "—"}</td><td className="n">{money(l.net)}</td><td className="n">{money(l.vat)}</td><td className="n">{money(l.amount)}</td></tr>
          )),
          <tr key="tot" className="tot"><td colSpan={5} className="t">المجموع</td><td className="n">{money(st.vat.reduce((n, v) => n + v.net, 0))}</td><td className="n">{money(st.vat.reduce((n, v) => n + v.vat, 0))}</td><td className="n">{money(st.total)}</td></tr>,
        ] },
      title("t2", "أعمار المستحق"),
      { kind: "table", key: "age", tableClass: "rp", tailRows: 0, colgroup: cols(AGING_BUCKETS.map(() => null)),
        head: <tr>{AGING_BUCKETS.map((b) => <th key={b}>{BUCKET_LABEL[b]}</th>)}</tr>, rows: [<tr key="a">{AGING_BUCKETS.map((b) => <td key={b} className="n">{money(st.buckets[b])}</td>)}</tr>] },
      title("t3", "ملخص الوثائق"),
      { kind: "table", key: "docs", tableClass: "rp", tailRows: 0, colgroup: cols([null, "26mm", "34mm", "34mm", "34mm"]),
        head: <tr>{["الوثيقة", "النوع", "القيمة شاملة الضريبة", "المسدَّد", "المتبقي"].map((h) => <th key={h}>{h}</th>)}</tr>,
        rows: st.docs.map((d) => <tr key={d.serial}><td className="nw"><L>{d.serial}</L></td><td>{d.kind === "contract" ? "عقد" : "عرض سعر"}</td><td className="n">{money(d.billable)}</td><td className="n">{money(d.settled)}</td><td className="n">{money(d.outstanding)}</td></tr>) },
      { kind: "block", key: "vat", node: (
        <>
          {st.vat.map((v) => <div key={v.rate} className="rp-note">ضريبة القيمة المضافة <L>{v.rate}%</L>: المبلغ قبل الضريبة <L>{money(v.net)}</L>، الضريبة <L>{money(v.vat)}</L>، الإجمالي <L>{money(v.gross)}</L></div>)}
          {st.credit > 0 && <div className="rp-note">للعميل رصيد دائن قدره <L>{money(st.credit)}</L> على وثائق أخرى، ولم يُخصم من المستحق أعلاه.</div>}
          {portal && <div className="rp-note">يشمل هذا الكشف وثائق المباني المتاحة في حساب البوابة فقط.</div>}
          <div className="rp-note">المبالغ بالريال السعودي. هذا الكشف ليس فاتورة ضريبية.</div>
        </>
      ) },
      title("t4", "بيانات السداد"),
      { kind: "table", key: "bank", tableClass: "rp", tailRows: 2, colgroup: cols(["40mm", null]), head: null,
        rows: ([["اسم المستفيد", co.beneficiary], ["البنك", co.bank], ["رقم الآيبان", <L key="i">{co.iban}</L>]] as [string, ReactNode][]).map(([k, v]) => <tr key={k} className="tot"><td className="t">{k}</td><td className="t">{v}</td></tr>) },
    ];
  }, [st, co, generatedOn, portal]);
  return <PagedDocument items={items} extraCss={reportCss} headerMm={LAYOUT.headerMm} footerMm={LAYOUT.footerMm} sideMm={LAYOUT.sideMm} letterheadUrl={letterheadUrl} watermark={false} />;
}
