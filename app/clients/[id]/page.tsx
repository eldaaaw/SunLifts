import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getClient, listClients } from "@/lib/clients";
import { AppShell } from "@/components/app-shell";
import { ClientProfileView } from "@/components/client-profile-view";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listClientInspections } from "@/lib/inspections";
import { clientAssets, contractSources } from "@/lib/assets";
import { ClientAssets } from "@/components/client-assets";
import { ClientParty } from "@/components/client-party";
import { partyOptions } from "@/lib/accounts";
import { pool } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const data = await getClient((await params).id);
  return { title: data ? `العميل ${data.client.name}` : "العميل" };
}

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageGuard("clients.manage");
  const { id } = await params;
  const data = await getClient(id);
  if (!data) notFound();
  const inspections = can(me, "inspections.view") ? await listClientInspections(id) : [];
  const [buildings, sources] = await Promise.all([clientAssets(id), contractSources(id)]);
  // «تابع لـ» شخص في الحسابات الجارية (لمن يرى الحسابات)
  const party = can(me, "accounts.view") ? {
    id: ((await pool.query(`select party_id from clients where id = $1`, [id])).rows[0]?.party_id ?? null) as string | null,
    options: (await partyOptions()).map((p) => ({ id: p.id, name: p.name })),
  } : null;
  const others = (await listClients()).filter((c) => c.id !== id).map((c) => ({ id: c.id, name: c.name, phone: c.phone }));
  return (
    <AppShell active="clients">
      <ClientProfileView client={data.client} docs={data.docs} blacklistFiles={data.blacklistFiles} inspections={inspections} others={others} manager={me.isAdmin}
        assets={<>
          {party && <ClientParty clientId={id} partyId={party.id} parties={party.options} canEdit={can(me, "accounts.edit")} />}
          <ClientAssets clientId={id} buildings={buildings} sources={sources} />
        </>} />
    </AppShell>
  );
}
