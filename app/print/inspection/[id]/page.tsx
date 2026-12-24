import { notFound } from "next/navigation";
import { getCheckItems, getInspection } from "@/lib/inspections";
import { loadSettings } from "@/lib/documents";
import { verifyPrintToken } from "@/lib/print-token";
import { InspectionSheet } from "@/components/inspection-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (محمية برمز HMAC)
export default async function InspectionPrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> }) {
  const { id } = await params;
  const { t = "" } = await searchParams;
  if (!verifyPrintToken(`inspection:${id}`, "full", t, "inspection")) notFound();
  const [data, settings, template] = await Promise.all([getInspection(id), loadSettings(), getCheckItems()]);
  if (!data) notFound();
  return <InspectionSheet data={data} letterheadUrl={settings.letterheadUrl} template={template} />;
}
