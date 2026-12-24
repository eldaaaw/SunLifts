import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { claimData } from "@/lib/claim";
import { renderClaimPdf } from "@/lib/pdf";

// GET /api/invoices/:id/pdf?mode=full|clean&inline=1  خطاب المطالبة المالية — لمن يدير السداد (كالسجل المالي نفسه)
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requirePerm("payments.manage");
    const { id } = await params;
    const sp = new URL(req.url).searchParams;
    const mode = sp.get("mode") ?? "full";
    if (mode !== "full" && mode !== "clean") throw new HttpError(400, "mode غير صالح");
    const d = await claimData(id, false);   // 404 برسالة واضحة قبل التوليد
    const pdf = await renderClaimPdf(id, mode);
    const name = `${d.claimNumber}${mode === "clean" ? "-clean" : ""}`.replace(/[^A-Za-z0-9-]/g, "-");
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${sp.get("inline") === "1" ? "inline" : "attachment"}; filename="${name}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) { return handleError(e); }
}
