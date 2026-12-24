import type { Metadata } from "next";
import { getAgentSummaries } from "@/lib/agents";
import { AppShell } from "@/components/app-shell";
import { AgentsView } from "@/components/agents-view";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "المناديب والعمولات" };

export default async function AgentsPage() {
  const me = await pageGuard("agents.view");
  return (
    <AppShell active="agents">
      <AgentsView agents={await getAgentSummaries()} manage={can(me, "agents.manage")} reports={can(me, "reports.view")} />
    </AppShell>
  );
}
