import { NextResponse } from "next/server";
import { z } from "zod";
import { setCommission } from "@/lib/agents";
import { handleError } from "@/lib/http";
import { requirePerm } from "@/lib/auth";

const body = z.object({
  agentId: z.string().uuid().optional().or(z.literal("")),
  percent: z.number().min(0).max(100).optional(),
  fixedAmount: z.number().min(0).max(1e10).optional(),   // مبلغ ثابت بدل النسبة (يُقدَّم عليها إن أُرسلا معاً)
  note: z.string().trim().optional(),
});

// PUT /api/commissions/:rootId  => تعيين/تعديل المندوب والعمولة (نسبة أو مبلغ ثابت) لعقد حتى بعد اعتماده، أو إزالته بـ agentId فارغ
export async function PUT(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    await requirePerm("agents.manage");
    const { rootId } = await params;
    const b = body.parse(await req.json());
    await setCommission(rootId, b.agentId || undefined, { percent: b.percent, fixedAmount: b.fixedAmount }, b.note);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
