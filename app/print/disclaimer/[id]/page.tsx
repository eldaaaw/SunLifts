import { notFound } from "next/navigation";
import { verifyPrintToken } from "@/lib/print-token";
import { disclaimerData } from "@/lib/disclaimer";
import { DisclaimerSheet } from "@/components/disclaimer-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (رمز HMAC للخطاب ونسخته). النص من اللقطة المحفوظة، فلا شيء منه في الرابط
export default async function DisclaimerPrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mode?: string; t?: string }> }) {
  const { id } = await params;
  const { mode = "full", t = "" } = await searchParams;
  if ((mode !== "full" && mode !== "clean") || !verifyPrintToken(`disclaimer:${id}`, mode, t, "disclaimer")) notFound();
  const data = await disclaimerData(id, mode === "full").catch(() => notFound());
  return <DisclaimerSheet data={data} />;
}
