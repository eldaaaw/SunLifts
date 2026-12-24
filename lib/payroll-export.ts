import { NextResponse } from "next/server";
import { HttpError } from "./errors";
import { canonicalQuery } from "./list-filters";
import { todayRiyadh } from "./dates";
import { statement } from "./payroll";
import { ENTRY_LABEL, hoursText, monthLabel } from "./payroll-types";
import { writeXlsx } from "./xlsx";
import { renderPayrollStatementPdf } from "./pdf";

const isDate = (s: string | null) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

/** ملف كشف حساب الموظف (PDF أو Excel) للفترة ?from&to — للرواتب ولـ«راتبي» */
export async function statementFile(id: string, sp: URLSearchParams): Promise<{ response: NextResponse; name: string; format: string }> {
  const format = sp.get("format") ?? "xlsx";
  if (format !== "xlsx" && format !== "pdf") throw new HttpError(400, "صيغة التصدير غير معروفة");
  const from = isDate(sp.get("from")) ? sp.get("from")! : undefined, to = isDate(sp.get("to")) ? sp.get("to")! : undefined;
  const st = await statement(id, from, to);
  const file = `statement-${todayRiyadh()}.${format}`;
  if (format === "pdf") {
    const pdf = await renderPayrollStatementPdf(id, canonicalQuery({ from, to }));
    return { name: st.employee.name, format, response: new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "private, no-store" } }) };
  }
  const rows: (string | number | null)[][] = [
    ["كشف حساب موظف", st.employee.name],
    ["المسمى الوظيفي", st.employee.jobTitle],
    ["الفترة", from || to ? `${from ?? "البداية"} إلى ${to ?? "اليوم"}` : "كل الحركات"],
    [],
    ["التاريخ", "البيان", "التفاصيل", "مستحق (له)", "مخصوم / مصروف (عليه)", "الرصيد"],
    ["", "الرصيد الافتتاحي", "", null, null, st.opening],
    ...st.entries.map((e) => {
      const credit = ["salary", "overtime", "cd_shift", "bonus"].includes(e.kind);
      const details = e.kind === "overtime" ? `${hoursText(e.hours)} × ${e.ratePercent}%${e.manual ? " (مبلغ يدوي)" : ` · أجر الساعة ${e.hourlyRate}`}`
        : e.kind === "salary" && e.period ? `راتب ${monthLabel(e.period)}` : e.kind === "payment" && e.method ? e.method : "";
      return [e.date, ENTRY_LABEL[e.kind] + (e.note ? ` - ${e.note}` : ""), details, credit ? e.amount : null, credit ? null : e.amount, e.balance];
    }),
    [],
    ["", "المجموع", "", st.totals.credited, st.totals.debited, st.totals.closing],
  ];
  const xlsx = writeXlsx([{ name: "كشف الحساب", rows, widths: [13, 36, 34, 16, 20, 16], boldRows: [0, 4, rows.length - 1] }]);
  return { name: st.employee.name, format, response: new NextResponse(new Uint8Array(xlsx), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "private, no-store" },
  }) };
}
