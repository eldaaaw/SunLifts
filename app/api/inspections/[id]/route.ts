import { NextResponse } from "next/server";
import { z } from "zod";
import { deleteInspection, INSPECTION_STATUSES, rescheduleInspection, setInspectionStatus } from "@/lib/inspections";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

const uuid = (id: string) => { if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "المعاينة غير موجودة"); return id; };

const patchSchema = z.union([
  z.object({ status: z.enum(INSPECTION_STATUSES), reason: z.string().max(500).optional() }),
  z.object({ scheduledAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "اختر موعد المعاينة") }),
]);

// PATCH /api/inspections/:id  => تغيير الحالة (مع سبب الرفض) أو إعادة الجدولة
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("inspections.edit");
    const id = uuid((await params).id);
    const body = patchSchema.parse(await req.json());
    if ("status" in body) {
      await setInspectionStatus(id, body.status, body.reason);
      await audit(me, "inspection.status", id, body.status);
    } else {
      await rescheduleInspection(id, body.scheduledAt);
      await audit(me, "inspection.reschedule", id, body.scheduledAt);
    }
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

// DELETE /api/inspections/:id  => حذف المعاينة وصورها (العقد الناتج عنها لا يتأثر)
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("inspections.edit");
    const id = uuid((await params).id);
    const serial = await deleteInspection(id);
    await audit(me, "inspection.delete", id, serial ?? undefined);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
