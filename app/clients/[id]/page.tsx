import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getClient, listClients } from "@/lib/clients";
import { AppShell } from "@/components/app-shell";
import { ClientProfileView } from "@/components/client-profile-view";
import { metadataUser, pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listClientInspections } from "@/lib/inspections";
import { clientAssets, contractSources } from "@/lib/assets";
import { ClientAssets } from "@/components/client-assets";
import { ClientParty } from "@/components/client-party";
import { partyOptions } from "@/lib/accounts";
import { db } from "@/lib/db";
import { listPortalUsers } from "@/lib/portal-admin";
import { ClientPortal } from "@/components/client-portal";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  if (!(await metadataUser("clients.manage"))) return { title: "العميل" };
  const data = await getClient((await params).id).catch(() => null);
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
    id: ((await db.query(`select party_id from clients where id = $1`, [id])).rows[0]?.party_id ?? null) as string | null,
    options: (await partyOptions()).map((p) => ({ id: p.id, name: p.name })),
  } : null;
  const others = (await listClients()).filter((c) => c.id !== id).map((c) => ({ id: c.id, name: c.name, phone: c.phone }));
  const portalUsers = can(me, "portal.manage") ? await listPortalUsers(id) : null;
  return (
    <AppShell active="clients">
      <ClientProfileView client={data.client} docs={data.docs} blacklistFiles={data.blacklistFiles} inspections={inspections} others={others} manager={me.isAdmin}
        assets={<>
          {party && <ClientParty clientId={id} partyId={party.id} parties={party.options} canEdit={can(me, "accounts.edit")} />}
          <ClientAssets clientId={id} buildings={buildings} sources={sources} />
          {portalUsers && <ClientPortal clientId={id} users={portalUsers} canFinance={can(me, "payments.manage")} buildings={buildings.map((b) => ({ id: b.id, name: b.label ? `${b.label} - ${b.name}` : b.name }))} />}
        </>} />
    </AppShell>
  );
}
