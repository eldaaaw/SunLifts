"use client";

import { useState } from "react";
import { Ellipsis, FileDown, Upload } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ReportDialog } from "@/components/report-dialog";
import { ImportContractsModal } from "@/components/import-contracts-modal";
import type { ReportKindKey } from "@/lib/report-options";

/**
 * إجراءات القائمة الإدارية على الجوال في زر «المزيد» واحد بجانب «+» (الاستيراد وتقرير PDF)، بدل أزرارها الكبيرة.
 * النافذتان نفسهما المستخدمتان على الشاشة الواسعة، تُفتحان من هنا بلا أزرارها.
 */
export function DocListMobileActions({ kind, baseQuery, scopeNote, agents, canImport, canReport }: {
  kind: ReportKindKey; baseQuery: string; scopeNote: string; agents?: { id: string; name: string }[]; canImport: boolean; canReport: boolean;
}) {
  const [dialog, setDialog] = useState<"import" | "report" | null>(null);
  if (!canImport && !canReport) return null;
  return (
    <>
      {/* modal={false}: تفتح النافذة بعد إغلاق القائمة دون أن يبقى التركيز معلّقاً */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label="إجراءات أخرى"
            className="press-feedback flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary/60 text-foreground hover:bg-secondary data-[state=open]:bg-secondary">
            <Ellipsis className="size-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {canImport && <DropdownMenuItem onSelect={() => setDialog("import")}><Upload />استيراد عقود من ملف</DropdownMenuItem>}
          {canReport && <DropdownMenuItem onSelect={() => setDialog("report")}><FileDown />تحميل تقرير PDF</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
      {canImport && <ImportContractsModal trigger={false} open={dialog === "import"} onOpenChange={(o) => setDialog(o ? "import" : null)} />}
      {canReport && <ReportDialog kind={kind} baseQuery={baseQuery} scopeNote={scopeNote} agents={agents} trigger={false} open={dialog === "report"} onOpenChange={(o) => setDialog(o ? "report" : null)} />}
    </>
  );
}
