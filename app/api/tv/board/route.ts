import { NextResponse } from "next/server";
import { boardData, tvCodeValid } from "@/lib/tv-board";
import { todayRiyadh } from "@/lib/dates";
import { handleError } from "@/lib/http";
import { lastTvRefresh } from "@/lib/tv-events";

export const dynamic = "force-dynamic";

// GET /api/tv/board?k=…  بيانات شاشة المكتب (بلا جلسة: المفتاح السري في الرابط بدلها، انظر lib/tv-board.ts)
export async function GET(req: Request) {
  try {
    if (!(await tvCodeValid(new URL(req.url).searchParams.get("k")))) return NextResponse.json({ error: "رابط الشاشة غير صالح أو تغيّر" }, { status: 403 });
    // refreshAt: وقت آخر «تحديث الشاشة الآن» (احتياط للشاشة التي فاتها الأمر الفوري)
    return NextResponse.json({ ...(await boardData(todayRiyadh())), refreshAt: lastTvRefresh() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return handleError(e); }
}
