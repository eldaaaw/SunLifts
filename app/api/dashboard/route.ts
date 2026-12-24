import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import { todayRiyadh } from "@/lib/dates";
import { DETAIL_PERM, DETAIL_SECTION, getDashboardDetail, isDetailKind } from "@/lib/dashboard-details";

// GET /api/dashboard?kind=payments&year=2026  => تفاصيل بطاقة أو مخطط من ملخص الأعمال
export async function GET(req: Request) {
  try {
    const me = await requirePerm("dashboard.view");
    const q = new URL(req.url).searchParams;
    const kind = q.get("kind");
    if (!isDetailKind(kind)) throw new HttpError(400, "نوع التفاصيل غير معروف");
    // قسم البطاقة في ملخص الأعمال (يُمنح من إدارة الأدوار) ثم صلاحية بياناتها
    const section = DETAIL_SECTION[kind];
    if ((section && !can(me, section)) || !can(me, DETAIL_PERM[kind])) throw new HttpError(403, "ليست لديك صلاحية لعرض هذه القائمة");
    const today = todayRiyadh();
    const y = Number(q.get("year"));
    const year = Number.isInteger(y) && y > 2000 && y < 2200 ? y : Number(today.slice(0, 4));
    return NextResponse.json({ groups: await getDashboardDetail(kind, year, today) });
  } catch (e) {
    return handleError(e);
  }
}
