import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { TasksBoard } from "@/components/tasks-board";
import { pageGuard } from "@/lib/auth";
import { nowRiyadh } from "@/lib/dates";
import { listTasks, taskOptions } from "@/lib/tasks";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "المهام" };

export default async function TasksPage() {
  const me = await pageGuard("tasks.view");
  // المدير: كل مهام الشركة؛ وغيره: المسندة إليه فقط (يُفرض في الاستعلام نفسه وفي كل مسارات الـ API)
  const [tasks, { users, clients, contracts }] = await Promise.all([listTasks(me), taskOptions()]);
  return (
    <AppShell active="tasks">
      {/* «الآن» من الخادم للعرض الأول (بتوقيت الرياض)، ثم يتحدث في المتصفح كل دقيقة */}
      <TasksBoard initial={tasks} users={me.isAdmin ? users : []} clients={clients} contracts={contracts} me={{ id: me.id, name: me.displayName || me.username, isAdmin: me.isAdmin }} now={nowRiyadh()} />
    </AppShell>
  );
}
