import { NextResponse } from "next/server";
import { getCheckItems, resetCheckItems, saveCheckItems, templateSchema } from "@/lib/inspections";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";

// GET => قالب قائمة الفحص الحالي | PUT => حفظه | DELETE => العودة للقالب الافتراضي
export async function GET() {
  try { await requirePerm("inspections.view"); return NextResponse.json({ items: await getCheckItems() }); } catch (e) { return handleError(e); }
}
export async function PUT(req: Request) {
  try {
    const me = await requirePerm("catalog.manage");
    const { items } = templateSchema.parse(await req.json());
    const saved = await saveCheckItems(items);
    await audit(me, "inspection.template", undefined, `${saved.length} بنداً`);
    return NextResponse.json({ items: saved });
  } catch (e) { return handleError(e); }
}
export async function DELETE() {
  try {
    const me = await requirePerm("catalog.manage");
    await resetCheckItems();
    await audit(me, "inspection.template.reset");
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
