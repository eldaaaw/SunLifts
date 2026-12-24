import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { setOpeningPaid } from "@/lib/balances";
import { clientIp } from "@/lib/client-ip";
import { handleError } from "@/lib/http";

const body = z.object({
  kind: z.enum(["contract", "quote"]),
  rootId: z.string().uuid("معرّف الوثيقة غير صالح"),
  amount: z.number(),
  reason: z.string().max(1000),
  password: z.string().max(200),
});

// PUT /api/balances/opening  => المسدَّد خارج النظام لعقد أو عرض (payments.opening + سبب + الرقم السري، ويُسجَّل في سجل العمليات)
export async function PUT(req: Request) {
  try {
    const me = await requireUser();
    const b = body.parse(await req.json());
    const r = await setOpeningPaid(me, b, { ip: await clientIp() });
    return NextResponse.json({ ok: true, ...r });
  } catch (e) { return handleError(e); }
}
