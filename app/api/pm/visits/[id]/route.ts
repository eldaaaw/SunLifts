import { NextResponse } from "next/server";
import { assignVisit, rescheduleVisit, saveResults, startVisit } from "@/lib/pm";
import { pmVisitActionSchema } from "@/lib/pm-types";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";

// PATCH /api/pm/visits/:id  { action: start | reschedule | assign | save, version, … }
// version يمنع الكتابة فوق تعديل مستخدم آخر (409)
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("visits.manage");
    const { id } = await params;
    const b = pmVisitActionSchema.parse(await req.json());
    if (b.action === "save") return NextResponse.json({ version: await saveResults(id, b) });   // حفظ متكرر أثناء العمل: بلا سجل
    if (b.action === "start") { await startVisit(id, b.version, me.id); await audit(me, "pm.visit.start", id); }
    else if (b.action === "reschedule") { await rescheduleVisit(id, b.version, b.date); await audit(me, "pm.visit.reschedule", id, b.date); }
    else { await assignVisit(id, b.version, b.assignedTo); await audit(me, "pm.visit.assign", id, b.assignedTo ?? "بلا فني"); }
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
