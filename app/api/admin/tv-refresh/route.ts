import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { requestTvRefresh } from "@/lib/tv-events";
import { requireTenantId } from "@/lib/db";

// POST /api/admin/tv-refresh  «تحديث الشاشة الآن»: أمر فوري لكل شاشات المكتب المتصلة. يعيد عدد المتصلة الآن
export async function POST() {
  try {
    const me = await requirePerm("users.manage");
    const r = requestTvRefresh(await requireTenantId());
    await audit(me, "tv.refresh", "شاشة المكتب", `${r.connected} متصلة`);
    return NextResponse.json(r);
  } catch (e) { return handleError(e); }
}
