import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { disclaimerData } from "@/lib/disclaimer";
import { renderDisclaimerPdf } from "@/lib/pdf";

// GET /api/disclaimers/:id/pdf?mode=full|clean&inline=1  خطاب إخلاء مسؤولية محفوظ بصيغة PDF
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("contracts.view");
    const { id } = await params;
    const sp = new URL(req.url).searchParams;
    const mode = sp.get("mode") ?? "full";
    if (mode !== "full" && mode !== "clean") throw new HttpError(400, "mode غير صالح");
    const d = await disclaimerData(id, false);   // 404 برسالة واضحة قبل التوليد
    const pdf = await renderDisclaimerPdf(id, mode);
    // اسم ملف بأحرف آمنة فقط (رقم عقد مستورد قد يحوي «/»)
    const name = `disclaimer-${d.contractNumber || "contract"}-${d.elevatorSerials.join("-")}${mode === "clean" ? "-clean" : ""}`.replace(/[^A-Za-z0-9-]/g, "-");
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${sp.get("inline") === "1" ? "inline" : "attachment"}; filename="${name}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) { return handleError(e); }
}
