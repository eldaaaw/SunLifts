import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { assignTicket, deleteTicket, setTicketStatus } from "@/lib/tickets-db";
import { canAny } from "@/lib/permissions";
import type { TicketStatus } from "@/lib/tickets";

type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/tickets/:id  { status }  نقل البلاغ إلى مرحلة (ومنها الإغلاق وإعادة الفتح)
//                        { assign: { teamId, freelancerId, reason } | { clear: true } }  تكليف فريق و/أو متعاون (لمن يوزّع البلاغات أو يدير الفرق والجهات)
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("tickets.view");
    const { status, assign } = await req.json().catch(() => ({}));
    if (assign !== undefined) {
      if (!canAny(me, ["users.manage", "tickets.dispatch"])) throw new HttpError(403, "تكليف البلاغات لمن يوزّعها أو يدير الفرق والجهات الخارجية");
      const t = await assignTicket((await params).id, assign ?? {}, me.id);
      await audit(me, assign?.clear ? "ticket.unassign" : "ticket.assign", `#${t.number}`,
        assign?.clear ? t.client : [t.assignment?.teamName, t.assignment?.freelancerName && `متعاون: ${t.assignment.freelancerName} — ${t.assignment.reason}`].filter(Boolean).join(" · ").slice(0, 400));
      return NextResponse.json(t);
    }
    const t = await setTicketStatus((await params).id, status as TicketStatus, me.id);
    if (status === "resolved" || status === "open") await audit(me, status === "resolved" ? "ticket.resolve" : "ticket.reopen", `#${t.number}`, t.client);
    return NextResponse.json(t);
  } catch (e) { return handleError(e); }
}

// DELETE /api/tickets/:id  حذف نهائي — للمدير فقط
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("tickets.view");
    if (!me.isAdmin) throw new HttpError(403, "حذف البلاغ للمدير فقط");
    const t = await deleteTicket((await params).id);
    await audit(me, "ticket.delete", `#${t.number}`, t.client);
    return NextResponse.json({ success: true });
  } catch (e) { return handleError(e); }
}
