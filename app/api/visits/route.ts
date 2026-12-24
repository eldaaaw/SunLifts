import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";
import {
  generateVisits,
  listVisits,
  quickVisits,
  visitStats,
} from "@/lib/visits";
import { dateSchema } from "@/lib/visit-types";
import { installVisits } from "@/lib/executions";

export async function GET(req: Request) {
  try {
    await requirePerm("visits.view");
    const q = new URL(req.url).searchParams;
    const filter = q.get("filter");
    const start = filter ? null : dateSchema.parse(q.get("start"));
    const end = filter ? null : dateSchema.parse(q.get("end"));
    if (
      start &&
      end &&
      (end <= start || (Date.parse(end) - Date.parse(start)) / 86400000 > 70)
    )
      throw new HttpError(400, "نطاق التقويم غير صالح");
    await generateVisits();
    // زيارات التركيب (من متابعة التنفيذ) مع زيارات الصيانة في نطاق التقويم؛ القوائم السريعة للصيانة وحدها
    const [visits, stats, installs] = await Promise.all([
      filter ? quickVisits(filter) : listVisits(start!, end!),
      visitStats(),
      filter ? Promise.resolve([]) : installVisits(start!, end!),
    ]);
    return NextResponse.json(
      { visits, stats, installs },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return handleError(e);
  }
}
