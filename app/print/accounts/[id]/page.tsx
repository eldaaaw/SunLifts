import { notFound } from "next/navigation";
import { loadSettings } from "@/lib/documents";
import { canonicalQuery } from "@/lib/list-filters";
import { verifyPrintToken } from "@/lib/print-token";
import { partyStatement } from "@/lib/accounts";
import { todayRiyadh } from "@/lib/dates";
import { AccountStatementSheet } from "@/components/account-statement-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (رمز HMAC يوقّع الشخص والفترة)
export default async function AccountStatementPrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const from = s("from"), to = s("to");
  if (!verifyPrintToken(`account:${id}`, "full", s("t") ?? "", canonicalQuery({ from, to }))) notFound();
  const today = todayRiyadh();
  const [st, settings] = await Promise.all([partyStatement(id, today, from, to), loadSettings()]);
  const period = from || to ? `من ${from ?? "البداية"} إلى ${to ?? today}` : "كل الحركات";
  return <AccountStatementSheet {...st} period={period} generatedOn={today} letterheadUrl={settings.letterheadUrl} companyName={settings.companyName} />;
}
