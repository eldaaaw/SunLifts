import { NextResponse } from "next/server";
import { inspectionScheduleSchema, isInspectionView, listInspections, scheduleInspection } from "@/lib/inspections";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

export async function GET(req: Request) {
  try {
    await requirePerm("inspections.view");
    const view = new URL(req.url).searchParams.get("view") ?? "";
    if (!isInspectionView(view)) throw new HttpError(400, "عرض المعاينات غير صالح");
    const { rows } = await listInspections({ view });
    return NextResponse.json({ rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return handleError(e); }
}

// POST /api/inspections  => جدولة معاينة جديدة (المرحلة الأولى، يُحجز لها رقم تسلسلي)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("inspections.edit");
    const input = inspectionScheduleSchema.parse(await req.json());
    const id = await scheduleInspection(input, me.id);
    await audit(me, "inspection.create", id, input.clientName);
    return NextResponse.json({ id });
  } catch (e) { return handleError(e); }
}
