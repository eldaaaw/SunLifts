"use client";
import { useMemo } from "react";
import { PagedDocument } from "./paged-document";
import { LAYOUT } from "./document-sheet";
import { reportItems, reportCss, reportLandscape } from "./report-items";
import { parseReportOpts } from "@/lib/report-options";
import type { ReportData } from "@/lib/reports";

// هوامش الصفحة الأفقية: الترويسة المركّبة أقصر من العمودية (30 مم) والتذييل شريط 13 مم
const LANDSCAPE = { headerMm: 34, footerMm: 18, sideMm: 14 };

/** صفحات التقرير على الورق الرسمي (نفس محرك تقسيم الوثائق إلى صفحات A4). للطباعة فقط (/print/report). */
export function ReportSheet({ data, letterheadUrl, sec, col }: { data: ReportData; letterheadUrl: string | null; sec?: string; col?: string }) {
  const opts = useMemo(() => parseReportOpts(data.kind, sec, col), [data.kind, sec, col]);
  const items = useMemo(() => reportItems(data, opts), [data, opts]);
  const landscape = reportLandscape(data.kind, opts);
  const m = landscape ? LANDSCAPE : LAYOUT;
  return (
    <PagedDocument items={items} extraCss={reportCss} headerMm={m.headerMm} footerMm={m.footerMm} sideMm={m.sideMm}
      letterheadUrl={letterheadUrl} watermark={false} landscape={landscape} />
  );
}
