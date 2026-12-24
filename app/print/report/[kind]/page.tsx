import { notFound } from "next/navigation";
import { buildReport, isReportKind } from "@/lib/reports";
import { loadSettings } from "@/lib/documents";
import { canonicalQuery } from "@/lib/list-filters";
import { verifyPrintToken } from "@/lib/print-token";
import { ReportSheet } from "@/components/report-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (محمية برمز HMAC يوقّع نوع التقرير ومرشحاته، فلا يُعدَّل أيٌّ منها)
export default async function ReportPrint({ params, searchParams }: { params: Promise<{ kind: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { kind } = await params;
  const sp = await searchParams;
  const flat: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(sp)) flat[k] = typeof v === "string" ? v : undefined;
  if (!isReportKind(kind) || !verifyPrintToken(`report:${kind}`, "full", flat.t ?? "", canonicalQuery(flat))) notFound();

  const [data, settings] = await Promise.all([buildReport(kind, flat), loadSettings()]);
  return <ReportSheet data={{ ...data, companyName: settings.companyName }} letterheadUrl={settings.letterheadUrl} sec={flat.sec} col={flat.col} />;
}
