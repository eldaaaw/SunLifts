import { NextResponse } from "next/server";
import { renderInspectionPdf } from "@/lib/pdf";
import { getInspection } from "@/lib/inspections";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export const runtime = "nodejs"; // Puppeteer لا يعمل على Edge

// GET /api/inspections/:id/pdf  => تقرير المعاينة
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("inspections.export");
    const { id } = await params;
    const ins = await getInspection(id);
    if (!ins) throw new HttpError(404, "المعاينة غير موجودة");
    const pdf = await renderInspectionPdf(ins.id);
    await audit(me, "inspection.pdf", ins.id, ins.serial);
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${ins.serial}.pdf"`, "Cache-Control": "private, no-store" },
    });
  } catch (e) { return handleError(e); }
}
