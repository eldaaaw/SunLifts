import { notFound } from "next/navigation";
import { loadSettings } from "@/lib/documents";
import { verifyPrintToken } from "@/lib/print-token";
import { clientStatement } from "@/lib/aging";
import { requireBankDetails } from "@/lib/company";
import { todayRiyadh } from "@/lib/dates";
import { ClientStatementSheet } from "@/components/client-statement-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (رمز HMAC يوقّع العميل)
export default async function ClientStatementPrint({ params, searchParams }: { params: Promise<{ clientId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { clientId } = await params;
  const { t, p } = await searchParams;
  const portalUser = typeof p === "string" ? p : "";
  if (!verifyPrintToken(`statement:${clientId}`, "full", typeof t === "string" ? t : "", `statement:${portalUser}`)) notFound();
  const [st, c, settings] = await Promise.all([clientStatement(clientId, portalUser || undefined), requireBankDetails(), loadSettings()]);
  return <ClientStatementSheet st={st} portal={!!portalUser} generatedOn={todayRiyadh()} letterheadUrl={settings.letterheadUrl}
    company={{ name: c.companyName, vatNumber: c.vatNumber, crNumber: c.crNumber, beneficiary: c.bankBeneficiary, bank: c.bankName, iban: c.bankIban }} />;
}
