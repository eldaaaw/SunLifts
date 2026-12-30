import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { partSchema } from "@/lib/dispatch-types";
import { handleError } from "@/lib/http";
import { createPart } from "@/lib/parts";
import { can } from "@/lib/permissions";

// POST /api/parts  قطعة جديدة (التكلفة لمن يراها فقط)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("inventory.manage");
    const p = partSchema.parse(await req.json().catch(() => ({})));
    if (!can(me, "costs.view")) delete p.unitCost;
    const id = await createPart(p, me.id);
    await audit(me, "part.create", p.code, p.name);
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}
