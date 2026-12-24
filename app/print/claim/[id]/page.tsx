import { notFound } from "next/navigation";
import { verifyPrintToken } from "@/lib/print-token";
import { claimData } from "@/lib/claim";
import { ClaimSheet } from "@/components/claim-sheet";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (رمز HMAC للمطالبة ونسختها)؛ البيانات من السجل المالي لا من الرابط
export default async function ClaimPrint({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mode?: string; t?: string }> }) {
  const { id } = await params;
  const { mode = "full", t = "" } = await searchParams;
  if ((mode !== "full" && mode !== "clean") || !verifyPrintToken(`claim:${id}`, mode, t, "claim")) notFound();
  const data = await claimData(id, mode === "full").catch(() => notFound());
  return <ClaimSheet data={data} />;
}
