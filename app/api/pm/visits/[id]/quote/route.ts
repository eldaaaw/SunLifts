import { NextResponse } from "next/server";
import { createPmQuote } from "@/lib/pm-quote";
import { audit, requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

// POST /api/pm/visits/:id/quote  => مسودة عرض سعر من البنود التي بها خلل (تكرار الضغط يعيد العرض نفسه)
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("quotes.create");
    if (!can(me, "visits.view")) throw new HttpError(403, "ليست لديك صلاحية لهذا الإجراء");
    const { id } = await params;
    const q = await createPmQuote(id, me.id);
    if (!q.existing) await audit(me, "pm.visit.quote", id, q.id);
    return NextResponse.json(q);
  } catch (e) { return handleError(e); }
}
