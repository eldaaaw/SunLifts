import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getAgent, getAgentLines, getAgentSummaries, getPayments } from "@/lib/agents";
import { todayRiyadh } from "@/lib/dates";
import { AppShell } from "@/components/app-shell";
import { AgentProfileView } from "@/components/agent-profile-view";
import { metadataUser, pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  if (!(await metadataUser("agents.view"))) return { title: "المندوب" };
  const a = await getAgent((await params).id).catch(() => null);
  return { title: a ? `المندوب ${a.name}` : "المندوب" };
}
export default async function AgentPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("agents.view");
  const { id } = await params;
  const agent = await getAgent(id);
  if (!agent) notFound();
  const [lines, sums] = await Promise.all([getAgentLines(id), getAgentSummaries()]);
  const summary = sums.find((x) => x.id === id)!;
  const payments = await getPayments(lines.map((l) => l.rootId));

  return (
    <AppShell active="agents">
      <AgentProfileView agent={agent} summary={summary} lines={lines} payments={payments} manage={can(me, "agents.manage")} today={todayRiyadh()} />
    </AppShell>
  );
}
