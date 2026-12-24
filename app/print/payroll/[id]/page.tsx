import { notFound } from "next/navigation";
import { loadSettings } from "@/lib/documents";
import { canonicalQuery } from "@/lib/list-filters";
import { verifyPrintToken } from "@/lib/print-token";
import { statement } from "@/lib/payroll";
import { todayRiyadh } from "@/lib/dates";
import { PayrollStatementSheet } from "@/components/payroll-statement-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (رمز HMAC يوقّع الموظف والفترة)
export default async function PayrollStatementPrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : undefined);
  const from = s("from"), to = s("to");
  if (!verifyPrintToken(`payroll:${id}`, "full", s("t") ?? "", canonicalQuery({ from, to }))) notFound();
  const [st, settings] = await Promise.all([statement(id, from, to), loadSettings()]);
  const period = from || to ? `من ${from ?? "البداية"} إلى ${to ?? todayRiyadh()}` : "كل الحركات";
  return <PayrollStatementSheet {...st} period={period} generatedOn={todayRiyadh()} letterheadUrl={settings.letterheadUrl} companyName={settings.companyName} />;
}
