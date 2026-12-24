import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { TaxInvoices } from "@/components/tax-invoices";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listPurchaseInvoices, listSuppliers, parseFilter } from "@/lib/purchase-invoices";
import { todayRiyadh } from "@/lib/dates";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الفواتير الضريبية" };

/**
 * الفواتير الضريبية (المشتريات والمصروفات): تسجيلها وتعديلها، والموردون برقمهم الضريبي، والاستيراد والتصدير.
 * المرشحات في الرابط (?from&to&q) فتُحفظ مع الصفحة ويتبعها التصدير.
 */
export default async function TaxInvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("purchases.view");
  const sp = await searchParams;
  const flat: Record<string, string | undefined> = {};
  for (const k of ["from", "to", "q"]) { const v = sp[k]; flat[k] = typeof v === "string" ? v : undefined; }
  const filter = parseFilter(flat);
  const [{ invoices, totals, truncated }, suppliers] = await Promise.all([listPurchaseInvoices(filter), listSuppliers()]);
  return (
    <AppShell active="tax-invoices">
      <TaxInvoices perms={{ create: can(me, "purchases.create"), edit: can(me, "purchases.edit"), delete: can(me, "purchases.delete"), export: can(me, "purchases.export") }} invoices={invoices} totals={totals} truncated={truncated} suppliers={suppliers} filter={filter} today={todayRiyadh()} />
    </AppShell>
  );
}
