import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { TasksArchive } from "@/components/tasks-archive";
import { pageGuard } from "@/lib/auth";
import { listArchivedTasks } from "@/lib/tasks";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "أرشيف المهام" };

export default async function TasksArchivePage() {
  const me = await pageGuard("tasks.view");
  // الصلاحيات نفسها: المدير يرى كل الأرشيف، وغيره ما أُسند إليه فقط
  const { tasks, total } = await listArchivedTasks(me);
  return (
    <AppShell active="tasks">
      <TasksArchive tasks={tasks} total={total} />
    </AppShell>
  );
}
