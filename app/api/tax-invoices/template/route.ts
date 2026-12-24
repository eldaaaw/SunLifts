import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { IMPORT_COLUMNS } from "@/lib/purchase-types";
import { writeXlsx } from "@/lib/xlsx";

export const runtime = "nodejs";

// GET /api/tax-invoices/template => قالب Excel للاستيراد (العناوين وصف مثال يُحذف قبل الرفع)
export async function GET() {
  try {
    await requirePerm("purchases.create");
    const xlsx = writeXlsx([{
      name: "الفواتير",
      rows: [[...IMPORT_COLUMNS], ["2026-11-01", "INV-1001", "مؤسسة المثال للتجارة", "300000000000003", 1000, 150, 1150, "مثال: احذف هذا الصف"]],
      widths: [14, 16, 34, 20, 18, 14, 16, 30],
    }]);
    return new NextResponse(new Uint8Array(xlsx), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="tax-invoices-template.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) { return handleError(e); }
}
