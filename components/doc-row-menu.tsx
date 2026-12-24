"use client";

import { useState } from "react";
import { Ban, Download, Ellipsis, FileClock, FileText, PencilLine, RotateCcw, Trash } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CancelContractDialog, DeleteContractDialog } from "@/components/contract-actions";
import type { DocState } from "@/lib/archive";

/** قائمة «المزيد» لكل وثيقة: العرض والتحميل أولاً، والإجراءات الهدّامة أخيراً باللون الأحمر */
export function DocRowMenu({ doc, isContract, canEdit, canExport = true, canCancel, canDelete }: {
  doc: { rootId: string; shownId: string; latestId: string; serial: string | null; state: DocState; revisions: number; cancelled: boolean; client: string };
  isContract: boolean; canEdit: boolean; canExport?: boolean; canCancel: boolean; canDelete: boolean;
}) {
  const [dialog, setDialog] = useState<"cancel" | "delete" | null>(null);
  const exported = doc.state === "official" || doc.state === "revising";
  const showCancel = isContract && canCancel && doc.state !== "draft";
  const showDelete = canDelete;
  const what = isContract ? "العقد" : "العرض";

  return (
    <>
      {/* modal={false}: تفتح نافذة التأكيد بعد إغلاق القائمة دون أن يبقى التركيز معلّقاً */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`خيارات ${what} ${doc.serial ?? doc.client}`}
            className="press-feedback flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-black/5 hover:text-foreground data-[state=open]:bg-black/5 data-[state=open]:text-foreground">
            <Ellipsis className="size-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuGroup>
            <DropdownMenuItem asChild><a href={`/documents/${doc.shownId}`}><FileText />فتح {what}</a></DropdownMenuItem>
            {exported && canExport && (
              <>
                <DropdownMenuItem asChild><a href={`/api/documents/${doc.shownId}/pdf?mode=full`}><Download />PDF رسمي</a></DropdownMenuItem>
                <DropdownMenuItem asChild><a href={`/api/documents/${doc.shownId}/pdf?mode=clean`}><Download />محتوى فقط</a></DropdownMenuItem>
              </>
            )}
            {canEdit && doc.state === "draft" && <DropdownMenuItem asChild><a href={`/documents/${doc.shownId}/edit`}><PencilLine />متابعة التعديل</a></DropdownMenuItem>}
            {canEdit && doc.state === "revising" && <DropdownMenuItem asChild><a href={`/documents/${doc.latestId}/edit`}><PencilLine />متابعة المراجعة</a></DropdownMenuItem>}
            {doc.revisions > 1 && <DropdownMenuItem asChild><a href={`/documents/${doc.shownId}/history`}><FileClock />سجل المراجعات ({doc.revisions})</a></DropdownMenuItem>}
          </DropdownMenuGroup>
          {(showCancel || showDelete) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                {showCancel && (doc.cancelled
                  ? <DropdownMenuItem onSelect={() => setDialog("cancel")}><RotateCcw />إعادة تفعيل العقد</DropdownMenuItem>
                  : <DropdownMenuItem variant="destructive" onSelect={() => setDialog("cancel")}><Ban />إلغاء العقد</DropdownMenuItem>)}
                {showDelete && <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}><Trash />حذف نهائي</DropdownMenuItem>}
              </DropdownMenuGroup>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {showCancel && <CancelContractDialog open={dialog === "cancel"} onOpenChange={(o) => setDialog(o ? "cancel" : null)} rootId={doc.rootId} serial={doc.serial} cancelled={doc.cancelled} />}
      {showDelete && <DeleteContractDialog kind={isContract ? "contract" : "quote"} open={dialog === "delete"} onOpenChange={(o) => setDialog(o ? "delete" : null)} rootId={doc.rootId} serial={doc.serial} />}
    </>
  );
}
