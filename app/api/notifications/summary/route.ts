import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { noticeSummary } from "@/lib/notifications";
import { todayRiyadh } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/notifications/summary => ملخص الجرس (يُحدَّث دورياً في المتصفح فيظهر الإسناد الجديد دون إعادة تحميل)
export async function GET() {
  try {
    const me = await requireUser();
    return NextResponse.json(await noticeSummary(me, todayRiyadh()), { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return handleError(e); }
}
