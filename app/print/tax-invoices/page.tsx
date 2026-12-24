import { notFound } from "next/navigation";
import { loadSettings } from "@/lib/documents";
import { canonicalQuery } from "@/lib/list-filters";
import { verifyPrintToken } from "@/lib/print-token";
import { filterLabel, listForPrint, parseFilter } from "@/lib/purchase-invoices";
import { todayRiyadh } from "@/lib/dates";
import { TaxInvoicesSheet } from "@/components/tax-invoices-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (محمية برمز HMAC يوقّع المرشحات، فلا يُعدَّل أيٌّ منها)
export default async function TaxInvoicesPrint({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const flat: Record<string, string | undefined> = {};
  for (const k of ["from", "to", "q", "t"]) { const v = sp[k]; flat[k] = typeof v === "string" ? v : undefined; }
  if (!verifyPrintToken("tax-invoices", "full", flat.t ?? "", canonicalQuery({ from: flat.from, to: flat.to, q: flat.q }))) notFound();
  const f = parseFilter(flat);
  const [{ invoices, totals }, settings] = await Promise.all([listForPrint(f), loadSettings()]);
  return <TaxInvoicesSheet invoices={invoices} totals={totals} filters={filterLabel(f)} generatedOn={todayRiyadh()} letterheadUrl={settings.letterheadUrl} companyName={settings.companyName} />;
}
