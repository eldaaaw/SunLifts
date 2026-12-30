import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";
import { quoteTicketParts } from "@/lib/parts-quote";
import { can } from "@/lib/permissions";

// POST /api/tickets/:id/parts-quote  => بنود القطع في مسودة عرض سعر البلاغ (تكرار الضغط لا يكرر بنداً)
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("quotes.create");
    if (!can(me, "tickets.view")) throw new HttpError(403, "ليست لديك صلاحية لهذا الإجراء");
    const { id } = await params, q = await quoteTicketParts(id, me.id, can(me, "quotes.edit"));
    if (q.added) await audit(me, "ticket.parts.quote", id, `${q.id} (${q.added})`);
    return NextResponse.json(q);
  } catch (e) { return handleError(e); }
}
