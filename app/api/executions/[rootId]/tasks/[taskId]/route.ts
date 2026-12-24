import { NextResponse } from "next/server";
import { requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { updateTask } from "@/lib/executions";
import { taskUpdateSchema } from "@/lib/execution-types";

// PATCH /api/executions/:rootId/tasks/:taskId  حالة البند ونسبة إنجازه وملاحظاته (أيّها أُرسل)
export async function PATCH(req: Request, { params }: { params: Promise<{ rootId: string; taskId: string }> }) {
  try {
    const me = await requirePerm("execution.manage");
    const { rootId, taskId } = await params;
    return NextResponse.json(await updateTask(rootId, taskId, taskUpdateSchema.parse(await req.json()), me.id));
  } catch (e) { return handleError(e); }
}
