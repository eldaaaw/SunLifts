import { NextResponse } from "next/server";
import { z } from "zod";
import { setQuoteTracking } from "@/lib/quote-tracking";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";
import { HttpError } from "@/lib/errors";

const body = z.object({
  status: z.enum(["prepared", "sent", "approved", "executed", "rejected"]).optional(),
  note: z.string().trim().max(500).optional(),
  contractRootId: z.string().optional(),     // "" = فك الربط
});

// PUT /api/quote-tracking/:rootId  => حالة العرض (تم إرساله/تم التعميد…) وملاحظته وربطه بعقد، حتى بعد الاعتماد.
// حالة الدفع محسوبة من السجل المالي (ترحيل 058)، فيُرفض إرسالها صراحةً.
export async function PUT(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    await requirePerm("quotes.track");
    const { rootId } = await params;
    const raw = await req.json();
    if (raw && typeof raw === "object" && "payment" in raw)
      throw new HttpError(400, "حالة الدفع تُحسب من المطالبات والتحصيلات: سجّل التحصيل في السجل المالي");
    await setQuoteTracking(rootId, body.parse(raw));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
