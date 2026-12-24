import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { addVisit } from "@/lib/executions";
import { visitInputSchema } from "@/lib/execution-types";

// POST /api/executions/:rootId/visits  زيارة تركيب (تظهر في تقويم الزيارات)
export async function POST(req: Request, { params }: { params: Promise<{ rootId: string }> }) {
  try {
    const me = await requirePerm("execution.manage");
    const { rootId } = await params;
    const v = await addVisit(rootId, visitInputSchema.parse(await req.json()), me.id);
    await audit(me, "execution.visit.add", rootId, v.date);
    return NextResponse.json(v, { status: 201 });
  } catch (e) { return handleError(e); }
}
