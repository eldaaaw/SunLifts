import { NextResponse } from "next/server";
import { inspectionExecutionSchema, saveExecution } from "@/lib/inspections";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { HttpError } from "@/lib/errors";

// PUT /api/inspections/:id/execute  => نتائج الموقع (المرحلة الثانية). تصبح مكتملة حين تكتمل قائمة الفحص
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("inspections.edit");
    const id = (await params).id;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, "المعاينة غير موجودة");
    const input = inspectionExecutionSchema.parse(await req.json());
    const status = await saveExecution(id, input, me.displayName);
    await audit(me, "inspection.execute", id, status);
    return NextResponse.json({ ok: true, status });
  } catch (e) { return handleError(e); }
}
