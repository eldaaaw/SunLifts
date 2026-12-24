import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { renewContract } from "@/lib/documents";

// POST /api/documents/:id/renew  تجديد العقد المعتمد: مسودة عقد جديد مدته بعد نهاية السابق (أو عقد التجديد القائم)
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("contracts.create");
    const { id } = await params;
    const r = await renewContract(id, me.id);
    if (!r.existing) await audit(me, "contract.renew", id);
    return NextResponse.json(r, { status: r.existing ? 200 : 201 });
  } catch (e) { return handleError(e); }
}
