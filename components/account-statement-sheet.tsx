"use client";
import { useMemo, type ReactNode } from "react";
import { PagedDocument, type Item } from "./paged-document";
import { LAYOUT } from "./document-sheet";
import { reportCss } from "./report-items";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { KIND, ROLE_LABEL, balanceWord, type Custody, type Party, type PartyEntry } from "@/lib/accounts-types";
import { entryDetailsText } from "@/lib/accounts-text";

/** كشف حساب شخص على الورق الرسمي (للطباعة فقط: /print/accounts/[id]) */
const L = ({ children }: { children: ReactNode }) => <span className="ltr">{children}</span>;
const COLS: [string, string?][] = [["التاريخ", "19mm"], ["البيان"], ["التفاصيل", "46mm"], ["عليه", "22mm"], ["له", "22mm"], ["الرصيد", "24mm"]];
const signed = (n: number) => `${money(Math.abs(n))} ${balanceWord(n)}`.trim();

export function AccountStatementSheet({ party, opening, entries, custodies, totals, period, generatedOn, letterheadUrl, companyName }: {
  party: Party; opening: number; entries: PartyEntry[]; custodies: Custody[];
  totals: { debit: number; credit: number; closing: number; custodyOpen: number };
  period: string; generatedOn: string; letterheadUrl: string | null; companyName: string;
}) {
  const items = useMemo<Item[]>(() => {
    const open = custodies.filter((c) => c.status === "open" || c.status === "overdue");
    const head: Item = { kind: "block", key: "h", keepWithNext: true, node: (
      <>
        <div className="rp-title">كشف حساب</div>
        <div className="rp-sub">{companyName ? `${companyName} · ` : ""}تاريخ الكشف <L>{slashDate(generatedOn)}</L></div>
        <div className="rp-filters">{party.name} · {ROLE_LABEL[party.role]}{party.phone ? <> · <L>{party.phone}</L></> : null} · {period}</div>
        <div className="rp-sum">
          <div><div className="l">عليه في الفترة</div><div className="v"><L>{money(totals.debit)}</L></div></div>
          <div><div className="l">له في الفترة</div><div className="v"><L>{money(totals.credit)}</L></div></div>
          <div><div className="l">العهد المفتوحة</div><div className="v"><L>{money(totals.custodyOpen)}</L></div><div className="s">{open.length ? `${open.length} عهدة` : "لا عهد مفتوحة"}</div></div>
          <div><div className="l">الرصيد</div><div className="v"><L>{signed(totals.closing)}</L></div></div>
        </div>
      </>
    ) };
    const rows: ReactNode[] = [
      <tr key="open"><td className="nw">—</td><td className="t">الرصيد الافتتاحي</td><td /><td /><td /><td className="n">{signed(opening)}</td></tr>,
      ...entries.map((e) => (
        <tr key={e.id}>
          <td className="nw"><L>{slashDate(e.date)}</L></td>
          <td className="t wrap">{KIND[e.kind].label}{e.note ? ` - ${e.note}` : ""}</td>
          <td className="t wrap">{entryDetailsText(e)}</td>
          <td className="n">{KIND[e.kind].sign > 0 ? money(e.amount) : ""}</td>
          <td className="n">{KIND[e.kind].sign < 0 ? money(e.amount) : ""}</td>
          <td className="n">{signed(e.balance)}</td>
        </tr>
      )),
      <tr key="tot" className="tot"><td colSpan={3} className="t">المجموع</td><td className="n">{money(totals.debit)}</td><td className="n">{money(totals.credit)}</td><td className="n">{signed(totals.closing)}</td></tr>,
    ];
    const table: Item = {
      kind: "table", key: "list", tableClass: "rp", tailRows: 1,
      colgroup: <colgroup>{COLS.map((c, i) => <col key={i} style={c[1] ? { width: c[1] } : undefined} />)}</colgroup>,
      head: <tr>{COLS.map((c) => <th key={c[0]}>{c[0]}</th>)}</tr>,
      rows,
    };
    const out: Item[] = [head, table];
    if (open.length) {
      out.push({
        kind: "table", key: "cust", tableClass: "rp", tailRows: 0,
        colgroup: <colgroup><col style={{ width: "18mm" }} /><col /><col style={{ width: "22mm" }} /><col style={{ width: "22mm" }} /><col style={{ width: "22mm" }} /><col style={{ width: "24mm" }} /></colgroup>,
        head: <tr><th>العهدة</th><th>الغرض</th><th>موعد التصفية</th><th>المصروف</th><th>المُصفّى</th><th>المتبقي</th></tr>,
        rows: open.map((c) => (
          <tr key={c.id}><td className="nw">رقم {c.number}</td><td className="t wrap">{c.purpose}</td><td className="nw">{c.dueOn ? <L>{slashDate(c.dueOn)}</L> : "—"}</td>
            <td className="n">{money(c.issued)}</td><td className="n">{money(c.settled)}</td><td className="n">{money(c.remaining)}</td></tr>
        )),
      });
    }
    out.push({ kind: "block", key: "s", node: (
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10mm", marginTop: "10mm", fontSize: "10pt" }}>
        <div>توقيع صاحب الحساب: ............................</div><div>المحاسب: ............................</div>
      </div>
    ) });
    return out;
  }, [party, opening, entries, custodies, totals, period, generatedOn, companyName]);
  return <PagedDocument items={items} extraCss={reportCss} headerMm={LAYOUT.headerMm} footerMm={LAYOUT.footerMm} sideMm={LAYOUT.sideMm} letterheadUrl={letterheadUrl} watermark={false} />;
}
