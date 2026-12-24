import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { renderStickersPdf } from "@/lib/pdf";
import { printPdf } from "@/lib/printer";
import { contractStickers, publicBaseUrl } from "@/lib/stickers";

const body = z.object({ elevatorIds: z.array(z.string().uuid()).min(1, "اختر مصعداً واحداً على الأقل").max(200) });

// POST /api/contracts/:rootId/stickers/print  { elevatorIds }  يطبع ستيكر لكل مصعد على طابعة الستيكرات مباشرة (CUPS في السيرفر)
export async function POST(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("contracts.view");
    const { rootId } = await params;
    const parsed = body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "بيانات غير صالحة" }, { status: 400 });
    const data = await contractStickers(rootId, parsed.data.elevatorIds);
    const ids = data.stickers.map((s) => s.id);
    const pdf = await renderStickersPdf(rootId, ids, publicBaseUrl(req));
    const job = await printPdf(pdf, `stickers ${data.contractNumber}`);
    await audit(me, "contract.stickers.print", rootId, `${job.printer} ${job.jobId}: ${data.stickers.map((s) => s.serial).join(", ")}`);
    return NextResponse.json({ ok: true, count: ids.length, jobId: job.jobId, printer: job.printer });
  } catch (e) { return handleError(e); }
}
