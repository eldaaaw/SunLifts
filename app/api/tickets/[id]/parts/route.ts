import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { usageSchema } from "@/lib/dispatch-types";
import { handleError } from "@/lib/http";
import { reservePart } from "@/lib/parts";

// POST /api/tickets/:id/parts  { partId, quantity }  حجز قطعة للبلاغ
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("tickets.view");
    const i = usageSchema.parse(await req.json().catch(() => ({})));
    const r = await reservePart((await params).id, i, me.id);
    await audit(me, "ticket.part.reserve", `#${r.number}`, `${i.partId} × ${i.quantity}`);
    return NextResponse.json({ id: r.id }, { status: 201 });
  } catch (e) { return handleError(e); }
}
