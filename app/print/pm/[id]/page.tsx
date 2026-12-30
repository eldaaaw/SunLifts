import { notFound } from "next/navigation";
import { getPmVisit } from "@/lib/pm";
import { loadSettings } from "@/lib/documents";
import { verifyPrintToken } from "@/lib/print-token";
import { PmVisitSheet } from "@/components/pm-visit-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (محمية برمز HMAC)
export default async function PmVisitPrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> }) {
  const { id } = await params;
  const { t = "" } = await searchParams;
  if (!verifyPrintToken(`pm:${id}`, "full", t, "pm")) notFound();
  const [visit, settings] = await Promise.all([getPmVisit(id), loadSettings()]);
  if (visit?.status !== "completed") notFound();
  // تُرسل للمتصفح بيانات التقرير وحدها: لا اسم داخلي للعقد ولا ملاحظات الجدول
  return <PmVisitSheet data={{ ...visit, internalName: "", scheduleNotes: "" }} letterheadUrl={settings.letterheadUrl} />;
}
