import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { checkTicketInput, createTicket } from "@/lib/tickets-db";

// POST /api/tickets  تسجيل بلاغ جديد (لمن يتابع البلاغات)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("tickets.view");
    const t = await createTicket(checkTicketInput(await req.json().catch(() => ({}))), me.id);
    await audit(me, "ticket.create", `#${t.number}`, t.client);
    return NextResponse.json(t, { status: 201 });
  } catch (e) { return handleError(e); }
}
