import { notFound } from "next/navigation";
import { loadDocument } from "@/lib/documents";
import { verifyPrintToken } from "@/lib/print-token";
import { DocumentSheet } from "@/components/document-sheet";
import { isPart, stripCosts, stripInternal } from "@/lib/attachments";
import type { PdfMode } from "@/lib/types";

export const dynamic = "force-dynamic";

// صفحة داخلية يفتحها Puppeteer فقط (محمية برمز HMAC)
export default async function PrintPage({
  params, searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mode?: string; part?: string; t?: string }>;
}) {
  const { id } = await params;
  const { mode = "full", part = "contract", t = "" } = await searchParams;
  if ((mode !== "full" && mode !== "clean") || !isPart(part) || !verifyPrintToken(id, mode, t, part)) notFound();

  const data = await loadDocument(id);
  if (!data) notFound();

  if (part === "internal" && data.docType !== "quote") notFound();
  // التكلفة داخلية: تُحذف من البيانات قبل أن تصل إلى المكوّن في كل جزء عدا النسخة الداخلية (حتى لا تدخل صفحة الطباعة أصلاً)
  // والاسم الداخلي للعقد لا يُطبع في أي جزء، ولا حتى النسخة الداخلية
  const safe = stripInternal(part === "internal" ? data : stripCosts(data));
  return <DocumentSheet data={safe} mode={mode as PdfMode} part={part} />;
}
