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
  const { t } = await searchParams;
  if (!verifyPrintToken(`statement:${clientId}`, "full", typeof t === "string" ? t : "", "statement")) notFound();
  const [st, c, settings] = await Promise.all([clientStatement(clientId), requireBankDetails(), loadSettings()]);
  return <ClientStatementSheet st={st} generatedOn={todayRiyadh()} letterheadUrl={settings.letterheadUrl}
    company={{ name: c.companyName, vatNumber: c.vatNumber, crNumber: c.crNumber, beneficiary: c.bankBeneficiary, bank: c.bankName, iban: c.bankIban }} />;
}
