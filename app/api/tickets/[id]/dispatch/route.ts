import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { dispatchTicket, ticketLog } from "@/lib/dispatch";
import { dispatchActionSchema, LEVEL_LABEL, type TicketOps } from "@/lib/dispatch-types";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";
import { partOptions, ticketParts } from "@/lib/parts";
import { can } from "@/lib/permissions";
import { PRIORITY_LABEL } from "@/lib/tickets";

type Ctx = { params: Promise<{ id: string }> };
const uuid = (id: string) => { if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "البلاغ غير موجود"); return id; };

// GET /api/tickets/:id/dispatch  سجل التوزيع والتصعيد وقطع البلاغ والقطع المتاحة (داخلي)
export async function GET(_req: Request, { params }: Ctx) {
  try {
    await requirePerm("tickets.view");
    const id = uuid((await params).id);
    const [log, parts, options] = await Promise.all([ticketLog(id), ticketParts(id), partOptions()]);
    return NextResponse.json({ ...log, parts, options } satisfies TicketOps, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return handleError(e); }
}

// POST /api/tickets/:id/dispatch  { action: acknowledge | arrive | note } لمن يتابع البلاغات، { priority | escalate } لمن يوزّعها
export async function POST(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("tickets.view");
    const id = uuid((await params).id), a = dispatchActionSchema.parse(await req.json().catch(() => ({})));
    if ((a.action === "priority" || a.action === "escalate") && !can(me, "tickets.dispatch")) throw new HttpError(403, "تغيير الأهمية والتصعيد لمن يوزّع البلاغات");
    const t = await dispatchTicket(id, a, me.id);
    await audit(me, `ticket.${a.action}`, `#${t.number}`, a.action === "priority" ? PRIORITY_LABEL[a.priority] : a.action === "escalate" ? `${LEVEL_LABEL[a.level]}: ${a.note}`.slice(0, 400) : t.client);
    return NextResponse.json(t);
  } catch (e) { return handleError(e); }
}
