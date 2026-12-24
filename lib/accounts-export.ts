import { NextResponse } from "next/server";
import { HttpError } from "./errors";
import { canonicalQuery } from "./list-filters";
import { todayRiyadh } from "./dates";
import { contentDisposition, documentFileName } from "./file-name";
import { listCollections, partyStatement, type CollectionFilter } from "./accounts";
import { KIND, ROLE_LABEL, balanceWord } from "./accounts-types";
import { entryDetailsText } from "./accounts-text";
import { writeXlsx } from "./xlsx";
import { renderAccountStatementPdf } from "./pdf";

const isDate = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** كشف حساب شخص (PDF أو Excel) للفترة ?from&to */
export async function accountStatementFile(id: string, sp: URLSearchParams): Promise<{ response: NextResponse; name: string; format: string }> {
  const format = sp.get("format") ?? "xlsx";
  if (format !== "xlsx" && format !== "pdf") throw new HttpError(400, "صيغة التصدير غير معروفة");
  const from = isDate(sp.get("from")) ? sp.get("from")! : undefined, to = isDate(sp.get("to")) ? sp.get("to")! : undefined;
  const today = todayRiyadh();
  const st = await partyStatement(id, today, from, to);
  const name = documentFileName(["كشف حساب", st.party.name], today, format);
  const headers = (type: string) => ({ "Content-Type": type, "Content-Disposition": contentDisposition("attachment", name, `account-${today}.${format}`), "Cache-Control": "private, no-store" });
  if (format === "pdf") {
    const pdf = await renderAccountStatementPdf(id, canonicalQuery({ from, to }));
    return { name: st.party.name, format, response: new NextResponse(new Uint8Array(pdf), { headers: headers("application/pdf") }) };
  }
  const w = balanceWord(st.totals.closing);
  const rows: (string | number | null)[][] = [
    ["كشف حساب", st.party.name],
    ["الصفة", ROLE_LABEL[st.party.role]],
    ["الفترة", from || to ? `${from ?? "البداية"} إلى ${to ?? "اليوم"}` : "كل الحركات"],
    [],
    ["التاريخ", "البيان", "التفاصيل", "عليه (لنا)", "له (علينا)", "الرصيد"],
    ["", "الرصيد الافتتاحي", "", null, null, st.opening],
    ...st.entries.map((e) => {
      const s = KIND[e.kind].sign;
      return [e.date, KIND[e.kind].label + (e.note ? ` - ${e.note}` : ""), entryDetailsText(e), s > 0 ? e.amount : null, s < 0 ? e.amount : null, e.balance];
    }),
    [],
    ["", "المجموع", "", st.totals.debit, st.totals.credit, st.totals.closing],
    ["", w ? `الرصيد: ${w} ${Math.abs(st.totals.closing).toFixed(2)}` : "الرصيد: لا شيء", "", null, null, null],
  ];
  const sheets = [{ name: "كشف الحساب", rows, widths: [13, 34, 40, 16, 16, 16], boldRows: [0, 4, rows.length - 2] }];
  if (st.custodies.length) {
    const c: (string | number | null)[][] = [["رقم العهدة", "الغرض", "تاريخ الصرف", "موعد التصفية", "المصروف", "المُصفّى", "المتبقي"],
      ...st.custodies.map((x) => [x.number, x.purpose, x.issuedOn, x.dueOn ?? "", x.issued, x.settled, x.remaining])];
    sheets.push({ name: "العهد", rows: c, widths: [12, 34, 14, 14, 14, 14, 14], boldRows: [0] });
  }
  return { name: st.party.name, format, response: new NextResponse(new Uint8Array(writeXlsx(sheets)), { headers: headers(XLSX_TYPE) }) };
}

/** التحصيلات (Excel) بفلاتر الصفحة */
export async function collectionsFile(f: CollectionFilter): Promise<NextResponse> {
  const list = await listCollections(f);
  const today = todayRiyadh();
  const rows: (string | number | null)[][] = [
    ["التحصيلات", f.from || f.to ? `${f.from ?? "البداية"} إلى ${f.to ?? "اليوم"}` : "كل الفترات"],
    [],
    ["التاريخ", "العميل", "العقد", "المطالبة", "المبلغ", "الطريقة", "المرجع", "استلمه", "سجّله"],
    ...list.map((c) => [c.date, c.clientName, c.contractSerial ?? "", c.invoiceNumber ? `#${c.invoiceNumber}` : "", c.amount, c.method, c.reference,
      c.transferTo ? `محوّلة إلى ${c.transferTo.name}` : c.collector?.name ?? "الشركة", c.receivedBy]),
    [],
    ["", "المجموع", "", "", Math.round(list.reduce((t, c) => t + c.amount, 0) * 100) / 100],
  ];
  const name = documentFileName(["التحصيلات"], today, "xlsx");
  return new NextResponse(new Uint8Array(writeXlsx([{ name: "التحصيلات", rows, widths: [13, 30, 16, 12, 14, 14, 18, 24, 18], boldRows: [0, 2, rows.length - 1] }])), {
    headers: { "Content-Type": XLSX_TYPE, "Content-Disposition": contentDisposition("attachment", name, `collections-${today}.xlsx`), "Cache-Control": "private, no-store" },
  });
}
