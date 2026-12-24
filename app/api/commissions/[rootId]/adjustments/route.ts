import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { addAdjustment } from "@/lib/agents";

const body = z.object({ amount: z.number({ invalid_type_error: "مبلغ التسوية مطلوب" }), reason: z.string().max(1000) });

// POST /api/commissions/:rootId/adjustments  تسوية عمولة: زيادة (موجب) أو خصم (سالب) بسبب مكتوب
export async function POST(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("agents.manage");
    const { rootId } = await params;
    const b = body.parse(await req.json());
    await addAdjustment(rootId, b.amount, b.reason, me.id);
    await audit(me, "commission.adjust", rootId, `${b.amount} · ${b.reason.slice(0, 200)}`);
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (e) { return handleError(e); }
}
