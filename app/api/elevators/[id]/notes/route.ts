import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { setElevatorNotes } from "@/lib/elevator-details";

const body = z.object({ notes: z.string().max(4000, "الملاحظات 4000 حرف كحد أقصى") });

// PUT /api/elevators/:id/notes  { notes }  ملاحظات المصعد الداخلية (تُحفظ تلقائياً من نافذة المصعد)
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("contracts.edit", "clients.manage");
    const { id } = await params;
    await setElevatorNotes(id, body.parse(await req.json().catch(() => ({}))).notes);
    await audit(me, "elevator.notes", id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
