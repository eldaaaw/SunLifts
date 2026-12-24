import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { loadDocument } from "@/lib/documents";
import { ContractBuilder, type ClientLite } from "@/components/contract-builder";
import { AppShell } from "@/components/app-shell";
import { listAgents } from "@/lib/agents";
import { listCatalog } from "@/lib/catalog";
import { listOptions } from "@/lib/options";
import { listUnits } from "@/lib/units";
import { can, canAny, LIBRARY_ADD, LIBRARY_VIEW } from "@/lib/permissions";
import { getLinkedContract } from "@/lib/quote-tracking";
import { docPerm, metadataUser, pageGuard } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const me = await metadataUser();
  const d = me ? await loadDocument((await params).id).catch(() => null) : null;
  if (!me || !d || !can(me, docPerm(d.docType, "edit"))) return { title: "تعديل وثيقة" };
  const kind = d.docType === "contract" ? "عقد" : "عرض سعر";
  return { title: `تعديل ${kind} ${d.serialNumber ?? "مسودة"}` };
}

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await pageGuard();                     // الجلسة والإيقاف وكلمة المرور المؤقتة قبل أي استعلام
  const data = await loadDocument(id);
  if (!data) notFound();
  const me = await pageGuard(docPerm(data.docType, "edit"));
  if (data.status !== "draft") redirect(`/documents/${id}`);   // المؤكدة لا تُعدَّل: استخدم "نسخة قابلة للتعديل"

  const { rows } = await db.query(`select id, name, vat_number, address, contact_person, phone, email from clients order by name`);
  const clients: ClientLite[] = rows.map((r) => ({
    id: r.id, name: r.name, vatNumber: r.vat_number ?? "", address: r.address ?? "",
    contactPerson: r.contact_person ?? "", phone: r.phone ?? "", email: r.email ?? "",
  }));

  const { settings, status, serialNumber, revision, ...initial } = data;
  const [agents, catalog, options, units] = await Promise.all([listAgents(true), canAny(me, LIBRARY_VIEW) ? listCatalog() : Promise.resolve([]), listOptions(), listUnits()]);
  const linkedId = data.quoteTracking?.contractRootId;
  const linked = linkedId ? await getLinkedContract(linkedId) : null;
  const prefill = linkedId ? { contractRootId: linkedId, contractLabel: linked?.serial ?? "عقد (مسودة)" } : undefined;
  return (
    <AppShell active={data.docType === "quote" ? "quotes" : "contracts"} bare>
      <ContractBuilder settings={settings} clients={clients} agents={agents} catalog={catalog} library={{ view: canAny(me, LIBRARY_VIEW), add: canAny(me, LIBRARY_ADD) }} options={options} units={units} prefill={prefill} initial={initial} revision={revision} canApprove={can(me, docPerm(data.docType, "approve"))} />
    </AppShell>
  );
}
