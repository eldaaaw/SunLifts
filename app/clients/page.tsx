import type { Metadata } from "next";
import { listClients } from "@/lib/clients";
import { AppShell } from "@/components/app-shell";
import { ClientsList } from "@/components/clients-list";
import { pageGuard } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "العملاء" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; blacklist?: string }> }) {
  await pageGuard("clients.manage");
  const { q = "", blacklist } = await searchParams;
  const clients = (await listClients()).map((c) => ({
    id: c.id, name: c.name, phone: c.phone, contactPerson: c.contactPerson, address: c.address, vatNumber: c.vatNumber,
    contracts: c.contracts, quotes: c.quotes, elevators: c.elevators, duplicate: c.duplicate, blacklisted: !!c.blacklisted,
    contractNumbers: c.contractNumbers.join(" "),
  }));
  return (
    <AppShell active="clients">
      <div className="space-y-5">
        <header>
          <h1 className="type-large-title">العملاء</h1>
          <p className="mt-1 text-sm text-muted-foreground">بيانات العملاء ومبانيهم ومصاعدهم، مع كل عقودهم وعروضهم. ادمج السجلات المكررة من ملف العميل.</p>
        </header>
        <ClientsList clients={clients} initialQuery={q} initialBlacklist={blacklist === "1"} />
      </div>
    </AppShell>
  );
}
