import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { addTransaction } from "@/lib/external-transactions";

const body = z.object({
  contractRootId: z.string(), contactId: z.string().min(1, "اختر الجهة الخارجية"),
  description: z.string().max(400), amount: z.number({ invalid_type_error: "التكلفة مطلوبة" }), date: z.string().max(10).optional(),
  ticketId: z.string().max(40).nullable().optional(),
});

// POST /api/external-transactions  تسجيل تعامل خارجي على عقد (لمن يرى التكلفة)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("costs.view");
    const b = body.parse(await req.json());
    const id = await addTransaction(b, me.id);
    await audit(me, "external-transaction.create", b.contractRootId, `${b.description.slice(0, 120)} · ${b.amount}`);
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}
