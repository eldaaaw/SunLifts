import { NextResponse } from "next/server";
import { checkTaskInput, deleteTask, setTaskDone, updateTask } from "@/lib/tasks";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";

export const runtime = "nodejs";

// PATCH /api/tasks/:id  body: { done: boolean }  => إنجاز المهمة أو إعادة فتحها
//                       أو بيانات المهمة كاملة  => تعديلها
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("tasks.view");
    const { id } = await params;
    const b = await req.json().catch(() => ({}));
    if (typeof b.done === "boolean" && Object.keys(b).length === 1) {
      const task = await setTaskDone(id, b.done, me);
      await audit(me, b.done ? "task.done" : "task.reopen", id, task.title.slice(0, 200));
      return NextResponse.json({ task });
    }
    const input = checkTaskInput(b);
    const task = await updateTask(id, input, me);
    await audit(me, "task.update", id, input.title.slice(0, 200));
    return NextResponse.json({ task });
  } catch (e) { return handleError(e); }
}

// DELETE /api/tasks/:id  => حذف المهمة (منشئها أو المدير)
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requirePerm("tasks.view");
    const { id } = await params;
    const title = await deleteTask(id, me);
    await audit(me, "task.delete", id, title.slice(0, 200));
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
