import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { searchVisits } from "@/lib/visits";

// GET /api/visits/search?q=  زيارات موقع بالاسم (المبنى/الحي/العميل/رقم العقد)
export async function GET(req: Request) {
  try {
    await requirePerm("visits.view");
    const q = new URL(req.url).searchParams.get("q") ?? "";
    return NextResponse.json({ groups: await searchVisits(q) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return handleError(e);
  }
}
