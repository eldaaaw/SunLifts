import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { renderStickersPdf } from "@/lib/pdf";
import { contractStickers, parseIds, publicBaseUrl } from "@/lib/stickers";

// GET /api/contracts/:rootId/stickers/pdf?ids=a,b&inline=1  معاينة ستيكرات المصاعد PDF (بلا ids = كل مصاعد العقد)
export async function GET(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    await requirePerm("contracts.view");
    const { rootId } = await params;
    const sp = new URL(req.url).searchParams;
    const data = await contractStickers(rootId, parseIds(sp.get("ids")));   // 404/409/400 برسالة واضحة قبل التوليد
    const pdf = await renderStickersPdf(rootId, data.stickers.map((s) => s.id), publicBaseUrl(req));
    const name = `stickers-${data.contractNumber || "contract"}`.replace(/[^A-Za-z0-9-]/g, "-");
    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${sp.get("inline") === "1" ? "inline" : "attachment"}; filename="${name}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) { return handleError(e); }
}
