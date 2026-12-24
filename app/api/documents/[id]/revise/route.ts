import { NextResponse } from "next/server";
import { createRevision } from "@/lib/documents";
import { handleError } from "@/lib/http";
import { requireDoc } from "@/lib/auth";

// POST /api/documents/:id/revise  body: { note?: string }
// "نسخة قابلة للتعديل": مسودة مراجعة جديدة (الأصل يبقى في الأرشيف). السبب اختياري ويظهر في السجل.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireDoc((await params).id, "edit");
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 500) : undefined;
    return NextResponse.json({ id: await createRevision(id, note) });
  } catch (e) {
    return handleError(e);
  }
}
