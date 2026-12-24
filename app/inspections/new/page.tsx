import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { InspectionScheduler } from "@/components/inspection-scheduler";
import { pageGuard } from "@/lib/auth";
import { pool } from "@/lib/db";
import { listAgents } from "@/lib/agents";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "جدولة معاينة" };

export default async function NewInspectionPage() {
  const me = await pageGuard("inspections.edit");
  // المناديب لمن يملك صلاحيتهم فقط (كما في صفحة المعاينة)
  const [{ rows }, agents] = await Promise.all([
    pool.query(`select id, name, phone from clients order by name`),
    can(me, "agents.view") ? listAgents() : Promise.resolve([]),
  ]);
  return (
    <AppShell active="inspections">
      <InspectionScheduler clients={rows.map((r) => ({ id: r.id as string, name: r.name as string, phone: (r.phone ?? "") as string }))}
        agents={agents.map((a) => ({ id: a.id, name: a.name }))} />
    </AppShell>
  );
}
