"use client";

import { slashDate } from "@/lib/dates";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Ban, ChevronRight, Copy, Download, Ellipsis, FileClock, FilePen, PencilLine, RefreshCw, RotateCcw, Send, Trash } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { fieldClassName } from "@/components/ui/field";
import { CancelContractDialog, DeleteContractDialog } from "@/components/contract-actions";
import { ShareStatus, useShare } from "@/components/share-buttons";

type Status = "draft" | "confirmed" | "superseded";

/**
 * رأس صفحة الوثيقة: الرقم في البداية، وفي النهاية الإجراء الأساسي وقائمة «المزيد» لبقية الإجراءات.
 * الإجراء الأساسي: إرسال للعميل (المعتمدة)، متابعة التعديل (المسودة)، أو تحميل PDF (النسخة القديمة).
 * hero (لوحة العقد): بطاقة كبيرة عنوانها title (اسم العميل) وتحته الحالات ثم location، وكل الإجراءات
 * (الإرسال والتعديل والتحميل) في قائمة «المزيد» وحدها في الزاوية. وتحتها children (شبكة بيانات العقد).
 */
export function DocumentHeader({ id, rootId, docType, status, serial, internalName, internalNameAction, meta, backHref, backLabel, canEdit, internalNamePrinted = false, canCreate = canEdit, canExport = true, pendingId, revisions, internalPdf, cancel, del, renewedDocId, hero, creator, children }: {
  id: string; rootId: string; docType: "contract" | "quote"; status: Status; serial: string | null; meta?: ReactNode;
  /** منشئ الوثيقة (الحساب الذي أنشأ أول نسخة منها): سطر صغير أعلى الصفحة داخل النظام فقط، لا يُطبع */
  creator?: { name: string; at: string } | null;
  /** الاسم الداخلي للعقد: يظهر تحت العنوان بوسم «داخلي، لا يُطبع» (المسودة والمعتمد) */
  internalName?: string;
  /** اسم المبنى مختار إظهاره في العقد (meta.showBuildingName) */
  internalNamePrinted?: boolean;
  /** زر تعديله السريع (بتأكيد كلمة المرور): يظهر بجواره، ووحده («إضافة اسم داخلي») إن لم يوجد اسم */
  internalNameAction?: ReactNode;
  backHref: string; backLabel: string; canEdit: boolean;
  /** نسخ الوثيقة وتجديد العقد (صلاحية الإنشاء)، وتحميل PDF (صلاحية التصدير) */
  canCreate?: boolean; canExport?: boolean;
  pendingId?: string; revisions: number; internalPdf: boolean;
  cancel?: { cancelled: boolean }; del?: { serial: string | null };
  /** العقد الذي جُدِّد به هذا العقد (يفتحه «تجديد العقد» بدل إنشاء آخر) */
  renewedDocId?: string;
  hero?: { title: ReactNode; location?: ReactNode }; children?: ReactNode;
}) {
  const router = useRouter();
  const share = useShare();
  const [dialog, setDialog] = useState<"revise" | "draft" | "cancel" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const isContract = docType === "contract";
  const exported = status !== "draft";
  const pdf = (mode: "full" | "clean", part = "contract") => `/api/documents/${id}/pdf?mode=${mode}&part=${part}`;

  async function post(url: string, init: RequestInit, onOk: (j: { id?: string; parentId?: string; docType?: string }) => void) {
    setBusy(true); setErr(null);
    try {
      const res = await fetch(url, init);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر تنفيذ العملية");
      onOk(j);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  /** نسخة قابلة للتعديل: مراجعة جديدة، والأصل يبقى في الأرشيف */
  const revise = () => post(`/api/documents/${id}/revise`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }) }, (j) => router.push(`/documents/${j.id}/edit`));
  /** نسخ كوثيقة جديدة لمبنى أو عميل آخر دون إعادة إدخال المواصفات والبنود */
  const duplicate = () => post(`/api/documents/${id}/duplicate`, { method: "POST" }, (j) => router.push(`/documents/${j.id}/edit`));
  /** تجديد العقد المعتمد: مسودة عقد جديد مدته بعد نهاية هذا العقد (أو عقد التجديد القائم) */
  const renew = () => post(`/api/documents/${id}/renew`, { method: "POST" }, (j) => router.push(`/documents/${j.id}${(j as { existing?: boolean }).existing ? "" : "/edit"}`));
  const deleteDraft = () => post(`/api/documents/${id}`, { method: "DELETE" }, (j) => router.push(j.parentId ? `/documents/${j.parentId}` : j.docType === "quote" ? "/quotes" : "/contracts"));

  const primary = status === "confirmed" && canExport
    ? <Button type="button" className="min-h-11 rounded-full px-5 font-semibold" disabled={share.busy !== null} onClick={() => share.send("client", "header")}><Send data-icon="inline-start" />{share.busy === "client" ? "جارٍ التجهيز…" : "إرسال للعميل"}</Button>
    : status === "draft" && canEdit
      ? <Button asChild className="min-h-11 rounded-full px-5 font-semibold"><a href={`/documents/${id}/edit`}><PencilLine data-icon="inline-start" />متابعة التعديل</a></Button>
      : exported && canExport ? <Button asChild className="min-h-11 rounded-full px-5 font-semibold"><a href={pdf("full")}><Download data-icon="inline-start" />تحميل PDF</a></Button> : null;

  const editItems = canEdit || canCreate;
  const hasDestructive = (canEdit && status === "draft") || !!cancel || !!del;

  const menu = (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="المزيد من الإجراءات" disabled={busy}
                className={`press-feedback flex size-11 items-center justify-center rounded-full text-foreground disabled:opacity-50 ${hero ? "bg-secondary/60 hover:bg-secondary data-[state=open]:bg-secondary" : "bg-white shadow-sm ring-1 ring-black/5 hover:bg-secondary data-[state=open]:bg-secondary"}`}>
                <Ellipsis className="size-5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {hero && status === "confirmed" && canExport && (
                <>
                  <DropdownMenuItem disabled={share.busy !== null} onSelect={() => share.send("client", "header")}><Send />إرسال للعميل (واتساب)</DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              {exported && canExport && (
                <DropdownMenuGroup>
                  <DropdownMenuItem asChild><a href={pdf("full")}><Download />{hero ? "تحميل العقد (PDF)" : "تحميل النسخة الرسمية (PDF)"}</a></DropdownMenuItem>
                  <DropdownMenuItem asChild><a href={pdf("clean")}><Download />تحميل المحتوى فقط (PDF)</a></DropdownMenuItem>
                  {internalPdf && <DropdownMenuItem asChild><a href={pdf("clean", "internal")}><Download />النسخة الداخلية (التكلفة والربح)</a></DropdownMenuItem>}
                </DropdownMenuGroup>
              )}
              {editItems && (
                <>
                  {exported && canExport && <DropdownMenuSeparator />}
                  <DropdownMenuGroup>
                    {canEdit && status === "confirmed" && (pendingId
                      ? <DropdownMenuItem asChild><a href={`/documents/${pendingId}/edit`}><FilePen />{hero ? "متابعة التعديل" : "متابعة المراجعة قيد التحرير"}</a></DropdownMenuItem>
                      : <DropdownMenuItem onSelect={() => { setNote(""); setDialog("revise"); }}>{hero ? <PencilLine /> : <FilePen />}{hero ? "تعديل" : "إنشاء نسخة قابلة للتعديل"}</DropdownMenuItem>)}
                    {canCreate && isContract && status === "confirmed" && (renewedDocId
                      ? <DropdownMenuItem asChild><a href={`/documents/${renewedDocId}`}><RefreshCw />فتح عقد التجديد</a></DropdownMenuItem>
                      : <DropdownMenuItem disabled={busy} onSelect={() => void renew()}><RefreshCw />تجديد العقد</DropdownMenuItem>)}
                    {canCreate && <DropdownMenuItem onSelect={() => void duplicate()}><Copy />{isContract ? "نسخ كعقد جديد" : "نسخ كعرض سعر جديد"}</DropdownMenuItem>}
                  </DropdownMenuGroup>
                </>
              )}
              {revisions > 1 && <DropdownMenuItem asChild><a href={`/documents/${id}/history`}><FileClock />سجل المراجعات ({revisions})</a></DropdownMenuItem>}
              {hasDestructive && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuGroup>
                    {canEdit && status === "draft" && <DropdownMenuItem variant="destructive" onSelect={() => setDialog("draft")}><Trash />حذف المسودة</DropdownMenuItem>}
                    {cancel && (cancel.cancelled
                      ? <DropdownMenuItem onSelect={() => setDialog("cancel")}><RotateCcw />إعادة تفعيل العقد</DropdownMenuItem>
                      : <DropdownMenuItem variant="destructive" onSelect={() => setDialog("cancel")}><Ban />إلغاء العقد</DropdownMenuItem>)}
                    {del && <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}><Trash />{isContract ? "حذف العقد نهائياً" : "حذف العرض نهائياً"}</DropdownMenuItem>}
                  </DropdownMenuGroup>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
  );

  // الاسم الداخلي تحت العنوان مباشرة، بوسم يوضح أنه لا يُطبع
  const internalLine = internalName ? (
    <p className="mt-1 flex flex-wrap items-center gap-2 text-base font-semibold text-foreground">
      {internalName}
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs leading-none font-medium text-slate-500">{internalNamePrinted ? "يظهر في العقد" : "داخلي، لا يُطبع"}</span>
      {internalNameAction}
    </p>
  ) : internalNameAction && <p className="mt-1 -ms-2 flex">{internalNameAction}</p>;

  return (
    <header className="space-y-3">
      {/* شريط التنقل بأسلوب iOS: الرجوع في البداية، و«المزيد» (خيارات العقد) في النهاية على السطر نفسه */}
      <div className="flex items-center justify-between gap-3">
        <a href={backHref} className="-ms-1 inline-flex min-h-9 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline">
          <ChevronRight aria-hidden="true" className="size-4" />{backLabel}
        </a>
        {hero && menu}
      </div>
      {creator && (
        <p className="-mt-1 text-xs text-muted-foreground">
          أنشأه: <span className="font-medium text-foreground/80">{creator.name}</span> · <bdi dir="ltr" className="tabular-nums">{slashDate(creator.at)}</bdi>
        </p>
      )}
      {hero ? (
        <div className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 md:p-6">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold leading-tight">{hero.title}</h1>
            {internalLine}
            {meta && <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">{meta}</div>}
            {hero.location && <div className="mt-2">{hero.location}</div>}
          </div>
          {children}
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            {/* الرقم وحده LTR (bdi) والعنوان يتبع اتجاه الصفحة، فيبقى في البداية مهما اتسع السطر تحته */}
            <h1 className="text-2xl font-bold tabular-nums"><bdi dir="ltr">{serial ?? "مسودة"}</bdi></h1>
            {internalLine}
            {meta && <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">{meta}</div>}
          </div>
          <div className="flex items-center gap-2">{primary}{menu}</div>
        </div>
      )}
      <ShareStatus from="header" />
      {busy && !dialog && <p role="status" className="text-sm text-muted-foreground">جارٍ التنفيذ…</p>}
      {err && !dialog && <p role="alert" className="text-sm text-red-700">{err}</p>}
      {status === "superseded" && <p className="text-sm text-muted-foreground">هذه نسخة قديمة محفوظة في الأرشيف، ويمكن تحميلها كما هي.</p>}

      <Dialog open={dialog === "revise"} onOpenChange={(o) => { if (!busy) setDialog(o ? "revise" : null); }}>
        <DialogContent dir="rtl" className="rounded-3xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">إنشاء نسخة قابلة للتعديل</DialogTitle>
            <DialogDescription>مراجعة جديدة تُحرَّر ثم تُعتمد، والنسخة الحالية تبقى في الأرشيف.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-2">
            <label htmlFor="rev-note" className="block text-sm font-medium">سبب التعديل <span className="text-xs font-normal text-muted-foreground">(اختياري، يظهر في سجل المراجعات)</span></label>
            <textarea id="rev-note" rows={3} maxLength={500} className={`${fieldClassName} resize-y py-2.5`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: العميل طلب رفع السعر وإضافة بند" />
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <DialogFooter className="sm:flex-col">
            <Button type="button" size="lg" className="min-h-11 w-full rounded-xl text-base font-bold" disabled={busy} onClick={() => void revise()}>{busy ? "جارٍ الإنشاء…" : "إنشاء المراجعة"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={dialog === "draft"} onOpenChange={(o) => { if (!busy) setDialog(o ? "draft" : null); }}>
        <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
          <AlertDialogTitle className="text-lg font-bold">حذف المسودة؟</AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground">تُحذف هذه المسودة نهائياً ولا يمكن التراجع.{pendingId ? "" : " النسخة المعتمدة (إن وُجدت) لا تتأثر."}</AlertDialogDescription>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          <div className="flex flex-col gap-2">
            <Button type="button" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700" onClick={() => void deleteDraft()}>{busy ? "جارٍ الحذف…" : "حذف"}</Button>
            <AlertDialogCancel asChild><Button type="button" variant="secondary" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      {cancel && <CancelContractDialog open={dialog === "cancel"} onOpenChange={(o) => setDialog(o ? "cancel" : null)} rootId={rootId} serial={serial} cancelled={cancel.cancelled} />}
      {del && <DeleteContractDialog kind={isContract ? "contract" : "quote"} open={dialog === "delete"} onOpenChange={(o) => setDialog(o ? "delete" : null)} rootId={rootId} serial={del.serial} redirectTo={isContract ? "/contracts" : "/quotes"} />}
    </header>
  );
}
