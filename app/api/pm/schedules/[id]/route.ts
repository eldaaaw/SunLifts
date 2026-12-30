import { NextResponse } from "next/server";
import { deleteSchedule, updateSchedule } from "@/lib/pm";
import { FREQUENCY_LABEL, pmScheduleUpdateSchema } from "@/lib/pm-types";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/pm/schedules/:id  => تعديل الجدول أو إيقافه واستئنافه
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("visits.manage");
    const { id } = await params;
    const input = pmScheduleUpdateSchema.parse(await req.json());
    const { wasActive } = await updateSchedule(id, input);
    await audit(me, wasActive === input.active ? "pm.schedule.update" : input.active ? "pm.schedule.resume" : "pm.schedule.pause", id, `${input.title} (${FREQUENCY_LABEL[input.frequency]})`);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// DELETE /api/pm/schedules/:id  => حذف جدول لم تبدأ له زيارة
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const me = await requirePerm("visits.manage");
    const { id } = await params;
    const title = await deleteSchedule(id);
    await audit(me, "pm.schedule.delete", id, title);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
