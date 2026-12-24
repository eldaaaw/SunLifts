import type { Metadata } from "next";
import { pool } from "@/lib/db";
import { loadSettings } from "@/lib/documents";
import { ContractBuilder, type ClientLite } from "@/components/contract-builder";
import { AppShell } from "@/components/app-shell";
import { listAgents } from "@/lib/agents";
import { listCatalog } from "@/lib/catalog";
import { listOptions } from "@/lib/options";
import { listUnits } from "@/lib/units";
import { getLinkedContract } from "@/lib/quote-tracking";
import { docPerm, pageGuard } from "@/lib/auth";
import { can, canAny, LIBRARY_ADD, LIBRARY_VIEW } from "@/lib/permissions";
import { getInspection, toPrefill } from "@/lib/inspections";
import { getVisit } from '@/lib/visits';
import { notFound, redirect } from 'next/navigation';

export const dynamic = "force-dynamic";

export async function generateMetadata({ searchParams }: { searchParams: Promise<{ type?: string }> }): Promise<Metadata> {
  return { title: (await searchParams).type === "quote" ? "عرض سعر جديد" : "عقد جديد" };
}
export default async function NewDocumentPage({ searchParams }: { searchParams: Promise<{ type?: string; contract?: string; inspection?: string; visit?:string; ticket?: string }> }) {
  const { type, contract: requestedContract, inspection, visit, ticket: ticketId } = await searchParams;
  const me = await pageGuard(docPerm(type === "quote" ? "quote" : "contract", "create"));
  let contract=requestedContract;
  let visitSite:string|undefined;
  if(visit) {
    await pageGuard('visits.view');
    if(type!=='quote') notFound();
    const detail=await getVisit(visit);
    if(detail.visit.status!=='completed_notes') notFound();
    if(detail.visit.quoteId) redirect(`/documents/${detail.visit.quoteId}`);
    contract=detail.visit.contractId;
    visitSite=detail.visit.siteName;
  }
  // عرض سعر من بلاغ: عميله وعقده (إن وُجد)؛ وإن صدر له عرض من قبل يُفتح هو
  let ticket: { id: string; number: number; client_id: string | null; location: string; contract_doc: string | null } | undefined;
  if (ticketId && /^[0-9a-f-]{36}$/i.test(ticketId)) {
    await pageGuard("tickets.view");
    if (type !== "quote") notFound();
    const t = (await pool.query(
      `select t.id, t.number, t.client_id, t.location, t.quote_root_id,
              (select id from documents x where x.root_id = t.contract_root_id order by (x.status = 'confirmed') desc, x.revision desc limit 1) as contract_doc,
              (select id from documents x where x.root_id = t.quote_root_id order by (x.status = 'confirmed') desc, x.revision desc limit 1) as quote_doc
         from tickets t where t.id = $1`, [ticketId])).rows[0];
    if (!t) notFound();
    if (t.quote_doc) redirect(`/documents/${t.quote_doc}`);
    ticket = t;
    if (t.contract_doc) contract = t.contract_doc;
  }
  const [settings, agents, catalog, options, units, { rows }] = await Promise.all([
    loadSettings(),
    listAgents(),
    // المكتبة لمن يصل إليها فقط (منتقي البنود والاقتراح أثناء الكتابة)
    canAny(me, LIBRARY_VIEW) ? listCatalog() : Promise.resolve([]),
    listOptions(),
    listUnits(),
    pool.query(`select id, name, vat_number, address, contact_person, phone, email from clients order by name`),
  ]);
  const clients: ClientLite[] = rows.map((r) => ({
    id: r.id, name: r.name, vatNumber: r.vat_number ?? "", address: r.address ?? "",
    contactPerson: r.contact_person ?? "", phone: r.phone ?? "", email: r.email ?? "",
  }));
  // عرض سعر جديد لعقد موجود: نأخذ عميل العقد وموقعه ونربط العرض به
  let prefill: { client?: ClientLite; projectLocation: string; contractRootId: string; contractLabel: string; visitId?:string; ticketId?: string; ticketNumber?: number } | undefined;
  if (type === "quote" && contract && /^[0-9a-f-]{36}$/i.test(contract)) {
    const c = (await pool.query(
      `select d.root_id, d.project_location, cl.id, cl.name, cl.vat_number, cl.address, cl.contact_person, cl.phone, cl.email
         from documents d join clients cl on cl.id = d.client_id where d.id = $1 and d.doc_type = 'contract'`, [contract])).rows[0];
    if (c) {
      const lc = await getLinkedContract(c.root_id);
      prefill = {
        client: { id: c.id, name: c.name, vatNumber: c.vat_number ?? "", address: c.address ?? "", contactPerson: c.contact_person ?? "", phone: c.phone ?? "", email: c.email ?? "" },
        projectLocation: visitSite ?? ticket?.location ?? c.project_location ?? "", contractRootId: c.root_id, contractLabel: lc?.serial ?? "عقد (مسودة)", visitId:visit,
        ...(ticket ? { ticketId: ticket.id, ticketNumber: ticket.number } : {}),
      };
    }
  }
  // بلاغ بلا عقد: عميله وموقعه فقط
  if (ticket && !prefill) {
    const cl = clients.find((x) => x.id === ticket.client_id);
    prefill = { ...(cl ? { client: cl } : {}), projectLocation: ticket.location, contractRootId: "", contractLabel: "", ticketId: ticket.id, ticketNumber: ticket.number };
  }
  // إنشاء من معاينة موقع: تُملأ بياناتها في العقد/العرض ويُربط الناتج بالمعاينة عند الحفظ
  const ins = !visit && inspection && can(me, "inspections.view") ? await getInspection(inspection) : null;
  return (
    <AppShell active={type === "quote" ? "quotes" : "contracts"} bare>
      <ContractBuilder settings={settings} clients={clients} agents={agents} catalog={catalog} library={{ view: canAny(me, LIBRARY_VIEW), add: canAny(me, LIBRARY_ADD) }} options={options} units={units} prefill={prefill} fromInspection={ins ? toPrefill(ins) : undefined} defaultType={type === "quote" ? "quote" : "contract"} canApprove={can(me, docPerm(type === "quote" ? "quote" : "contract", "approve"))} />
    </AppShell>
  );
}
