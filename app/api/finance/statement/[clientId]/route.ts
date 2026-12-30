import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { clientStatement } from "@/lib/aging";
import { requireBankDetails } from "@/lib/company";
import { renderClientStatementPdf } from "@/lib/pdf";
import { contentDisposition, documentFileName } from "@/lib/file-name";
import { todayRiyadh } from "@/lib/dates";

export const runtime = "nodejs"; // Puppeteer لا يعمل على Edge

// GET /api/finance/statement/:clientId  => كشف حساب العميل (البنود المفتوحة) PDF
export async function GET(_req: Request, { params }: { params: Promise<{ clientId: string }> }) {
  try {
    const me = await requirePerm("payments.manage");
    const { clientId } = await params;
    await requireBankDetails();                       // 409 واضح قبل فتح المتصفح
    const st = await clientStatement(clientId), day = todayRiyadh();
    const pdf = await renderClientStatementPdf(clientId);
    await audit(me, "finance.statement.pdf", clientId, st.client.name);
    return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": contentDisposition("attachment", documentFileName(["كشف حساب", st.client.name, day]), `statement-${day}.pdf`), "Cache-Control": "private, no-store" } });
  } catch (e) { return handleError(e); }
}
