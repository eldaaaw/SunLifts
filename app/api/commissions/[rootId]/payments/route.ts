import { NextResponse } from "next/server";
import { z } from "zod";
import { addPayment } from "@/lib/agents";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

const body = z.object({ amount: z.number().positive("المبلغ يجب أن يكون أكبر من صفر"), paidOn: z.string().optional(), note: z.string().trim().max(300).optional() });

// POST /api/commissions/:rootId/payments  => تسجيل تسليم عمولة (كلها أو جزء منها)
export async function POST(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    await requirePerm("agents.manage");
    const { rootId } = await params;
    const b = body.parse(await req.json());
    return NextResponse.json(await addPayment(rootId, b.amount, b.paidOn, b.note), { status: 201 });
  } catch (e) { return handleError(e); }
}
