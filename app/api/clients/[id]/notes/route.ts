import { NextResponse } from "next/server";
import { z } from "zod";
import { setClientNotes } from "@/lib/clients";
import { handleError } from "@/lib/http";
import { audit, requirePerm } from "@/lib/auth";

// PUT /api/clients/:id/notes  body: { notes }  => ملاحظات داخلية على العميل (فارغ = حذفها)
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("clients.manage");
    const { id } = await params;
    const { notes } = z.object({ notes: z.string().max(10000) }).parse(await req.json());
    await setClientNotes(id, notes);
    await audit(me, "client.notes", id);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
