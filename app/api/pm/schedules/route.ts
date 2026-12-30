import { NextResponse } from "next/server";
import { createSchedule, listSchedules } from "@/lib/pm";
import { FREQUENCY_LABEL, pmScheduleSchema } from "@/lib/pm-types";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";

// GET /api/pm/schedules  => جداول الصيانة الوقائية مع أقرب موعد والمتأخر
export async function GET() {
  try {
    await requirePerm("visits.view");
    return NextResponse.json({ rows: await listSchedules() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) { return handleError(e); }
}

// POST /api/pm/schedules  => جدول جديد لعقد أو مبنى أو مصعد، وتُنشأ زيارته الأولى فوراً
export async function POST(req: Request) {
  try {
    const me = await requirePerm("visits.manage");
    const input = pmScheduleSchema.parse(await req.json());
    const id = await createSchedule(input, me.id);
    await audit(me, "pm.schedule.create", id, `${input.title} (${FREQUENCY_LABEL[input.frequency]})`);
    return NextResponse.json({ id });
  } catch (e) { return handleError(e); }
}
