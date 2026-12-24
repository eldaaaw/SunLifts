import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { listEmployees } from "@/lib/payroll";
import { fmtHours, grossSalary, monthLabel } from "@/lib/payroll-types";
import { writeXlsx } from "@/lib/xlsx";

export const runtime = "nodejs";

// GET /api/payroll/export?month=YYYY-MM  => مسير رواتب الشهر (Excel)
export async function GET(req: Request) {
  try {
    const me = await requirePerm("payroll.export");
    const month = new URL(req.url).searchParams.get("month") ?? "";
    const list = (await listEmployees(month)).filter((e) => e.active || e.balance !== 0);
    await audit(me, "payroll.export", month);
    const header = ["الموظف", "المسمى", "الأساسي", "السكن", "المواصلات", "بدلات أخرى", "إجمالي الراتب", "راتب الشهر", "ساعات الإضافي", "مبلغ الإضافي", "بدل المناوبة", "مكافآت", "خصومات", "المصروف هذا الشهر", "الرصيد المتبقي"];
    const rows = list.map((e) => [e.name, e.jobTitle, e.baseSalary, e.housingAllowance, e.transportAllowance, e.otherAllowance, grossSalary(e),
      e.month.salary, e.month.overtimeHours ? fmtHours(e.month.overtimeHours) : null, e.month.overtime, e.month.allowances, e.month.bonus, e.month.deductions, e.month.paid, e.balance]);
    const sum = (i: number) => rows.reduce((t, r) => t + (Number(r[i]) || 0), 0);
    // الساعات بصيغة 2:30 (نص): مجموعها من الأرقام نفسها
    const total: (string | number | null)[] = ["المجموع", "", ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((i) => (i === 8 ? fmtHours(list.reduce((t, e) => t + e.month.overtimeHours, 0)) : Math.round(sum(i) * 100) / 100))];
    const xlsx = writeXlsx([{ name: `مسير ${monthLabel(month)}`, rows: [header, ...rows, [], total], widths: [26, 18, 12, 12, 12, 12, 14, 14, 12, 14, 14, 12, 12, 16, 16], boldRows: [rows.length + 2] }]);
    return new NextResponse(new Uint8Array(xlsx), {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="payroll-${month}.xlsx"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) { return handleError(e); }
}
