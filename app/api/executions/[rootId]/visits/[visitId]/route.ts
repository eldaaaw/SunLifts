import { NextResponse } from "next/server";
import { z } from "zod";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { deleteVisit, setVisitStatus } from "@/lib/executions";

type P = { params: Promise<{ rootId: string; visitId: string }> };

// PATCH  إنجاز زيارة التركيب أو إعادتها مجدولة
export async function PATCH(req: Request, { params }: P) {
  try {
    await requirePerm("execution.manage");
    const { rootId, visitId } = await params;
    const { status } = z.object({ status: z.enum(["scheduled", "done"]) }).parse(await req.json());
    await setVisitStatus(rootId, visitId, status);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}

export async function DELETE(_req: Request, { params }: P) {
  try {
    const me = await requirePerm("execution.manage");
    const { rootId, visitId } = await params;
    const r = await deleteVisit(rootId, visitId);
    await audit(me, "execution.visit.delete", rootId, r.date);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
