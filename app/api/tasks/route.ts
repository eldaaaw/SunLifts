import { NextResponse } from "next/server";
import { checkTaskInput, createTask } from "@/lib/tasks";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";

export const runtime = "nodejs";

// POST /api/tasks  body: { title, notes, dueDate, dueTime, high, assigneeId, clientId }  => مهمة جديدة
export async function POST(req: Request) {
  try {
    const me = await requirePerm("tasks.view");
    const input = checkTaskInput(await req.json().catch(() => ({})));
    const task = await createTask(input, me);
    await audit(me, "task.create", task.id, input.title.slice(0, 200));
    return NextResponse.json({ task });
  } catch (e) { return handleError(e); }
}
