"use client";
import { useState } from "react";
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { DocumentSheet } from "./document-sheet";
import { FitToWidth } from "./fit-to-width";
import { PART_LABEL, enabledAttachments, type Part } from "@/lib/attachments";
import type { DocumentData, PdfMode } from "@/lib/types";

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  data: DocumentData;
  /** بدونه (لا صلاحية اعتماد): معاينة فقط مع تنبيه */
  onConfirm?: () => Promise<void>;
  confirming: boolean;
  error?: string | null;
};

/** معاينة حية بنفس مكوّن الـ PDF (العقد ومرفقاته) + خياري: التأكيد والقفل / العودة للتعديل */
export function DraftPreviewModal({ open, onOpenChange, data, onConfirm, confirming, error }: Props) {
  const [mode, setMode] = useState<PdfMode>("full");
  const [part, setPart] = useState<Exclude<Part, "bundle">>("contract");
  const isQuote = data.docType === "quote";
  const atts = enabledAttachments(data);
  // عقد: العقد + مرفقاته | عرض سعر: نسخة العميل + النسخة الداخلية (بالتكلفة والربح)
  const tabs = ["contract", ...(isQuote ? (["internal"] as const) : atts)] as const;
  const shown = (tabs as readonly string[]).includes(part) ? part : "contract";   // جزء أُلغي تفعيله يعود للأصل
  const label = (p: (typeof tabs)[number]) => (p === "contract" && isQuote ? "نسخة العميل (بسعر البيع فقط)" : PART_LABEL[p]);

  return (
    <Dialog open={open} onOpenChange={(v) => !confirming && onOpenChange(v)}>
      <DialogContent closeDisabled={confirming} className="gap-3 sm:max-w-[900px]" dir="rtl">
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold">معاينة قبل الاعتماد</DialogTitle>
          <DialogDescription className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            راجع الوثيقة{atts.length ? " ومرفقاتها" : ""}{isQuote ? " (نسخة العميل ونسختك الداخلية بالتكلفة والربح)" : ""}. بعد الاعتماد يُمنح رقم تسلسلي ولا يمكن التعديل إلا بإنشاء مراجعة جديدة.
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-3">
          {/* شريط أدوات العارض: النمط (رسمي/محتوى) ثم النسخة أو الجزء، متجاوران على الشاشات الواسعة */}
          {(shown !== "internal" || tabs.length > 1) && (
            <div className="mt-6 mb-8 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
              {shown !== "internal" && (
                <SegmentedControl label="نمط المعاينة" value={mode} onChange={setMode}
                  options={[{ value: "full", label: "مع الورق الرسمي والتوقيع" }, { value: "clean", label: "المحتوى فقط" }]} />
              )}
              {tabs.length > 1 && (
                <SegmentedControl label={isQuote ? "نسخة عرض السعر" : "أجزاء الوثيقة"} value={shown} onChange={(p) => setPart(p)}
                  options={tabs.map((p) => ({ value: p, label: label(p) }))} />
              )}
            </div>
          )}

          {/* الصفحة تُلاءَم مع عرض النافذة (لا تُقصّ على الجوال ولا تظهر مصغّرة على الشاشة الكبيرة) */}
          <div className="overflow-x-hidden rounded-md border bg-muted p-1.5 sm:p-3">
            <FitToWidth>
              <DocumentSheet data={data} mode={mode} part={shown} />
            </FitToWidth>
          </div>

          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        </DialogBody>

        <DialogFooter className="gap-2 sm:justify-start">
          {onConfirm
            ? <Button onClick={onConfirm} disabled={confirming}>{confirming ? "جارٍ الاعتماد…" : "تأكيد واعتماد وقفل"}</Button>
            : <p className="text-sm text-muted-foreground">الاعتماد يحتاج صلاحية «اعتماد». احفظ المسودة ليعتمدها المسؤول.</p>}
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={confirming}>العودة للتعديل</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
