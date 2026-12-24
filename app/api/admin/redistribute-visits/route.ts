import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { applyRedistribution, previewRedistribution } from "@/lib/visit-redistribution";

// GET  /api/admin/redistribute-visits  معاينة: كم عقداً مستورداً وكم زيارة ستُنقل
export async function GET() {
  try {
    await requirePerm("users.manage");
    return NextResponse.json(await previewRedistribution());
  } catch (e) { return handleError(e); }
}

// POST /api/admin/redistribute-visits  «إعادة توزيع زيارات الاستيراد» (مرة واحدة؛ إعادته لا تغيّر ما ثُبّت)
export async function POST() {
  try {
    const me = await requirePerm("users.manage");
    const r = await applyRedistribution(me.id);
    await audit(me, "visits.redistribute", "زيارات الاستيراد", `${r.contracts} عقد · ${r.visits} زيارة`);
    return NextResponse.json(r);
  } catch (e) { return handleError(e); }
}
