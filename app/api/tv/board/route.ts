import { NextResponse } from "next/server";
import { boardData, tvTenant } from "@/lib/tv-board";
import { withTenant } from "@/lib/db";
import { todayRiyadh } from "@/lib/dates";
import { handleError } from "@/lib/http";
import { lastTvRefresh } from "@/lib/tv-events";

export const dynamic = "force-dynamic";

// GET /api/tv/board?k=…  بيانات شاشة المكتب (بلا جلسة: المفتاح السري في الرابط بدلها، انظر lib/tv-board.ts)
export async function GET(req: Request) {
  try {
    const tenantId = await tvTenant(new URL(req.url).searchParams.get("k"));
    if (!tenantId) return NextResponse.json({ error: "رابط الشاشة غير صالح أو تغيّر" }, { status: 403 });
    // refreshAt: وقت آخر «تحديث الشاشة الآن» (احتياط للشاشة التي فاتها الأمر الفوري)
    const data = await withTenant(tenantId, () => boardData(todayRiyadh()));
    return NextResponse.json({ ...data, refreshAt: lastTvRefresh(tenantId) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return handleError(e); }
}
