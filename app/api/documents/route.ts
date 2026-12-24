import { NextResponse } from "next/server";
import { documentInputSchema } from "@/lib/schemas";
import { saveDraft } from "@/lib/documents";
import { docPerm, requirePerm, requireDoc } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { linkInspection } from "@/lib/inspections";
import { handleError } from "@/lib/http";

// POST /api/documents  => إنشاء/تحديث مسودة
export async function POST(req: Request) {
  try {
    const input = documentInputSchema.parse(await req.json());
    // حفظ وثيقة جديدة = إنشاء، وحفظ مسودة قائمة = تعديل
    const me = await requirePerm(docPerm(input.docType, input.id ? "edit" : "create"));
    if (input.id) await requireDoc(input.id, 'edit');
    if (input.fromVisit) await requirePerm('visits.view');
    const id = await saveDraft(input, me.id);
    if (input.fromInspection && can(me, "inspections.view")) await linkInspection(input.fromInspection, id, input.docType);
    return NextResponse.json({ id });
  } catch (e) {
    return handleError(e);
  }
}
