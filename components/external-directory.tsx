"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Building2, Loader2, Plus, Star, Trash2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger, Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fieldClassName } from "@/components/ui/field";
import { MultiCombobox } from "@/components/ui/combobox";
import { StarRating } from "@/components/ui/star-rating";
import { nameInitial } from "@/lib/arabic-search";
import { AVAILABILITIES, AVAILABILITY_LABEL, KIND_BADGE, KIND_LABEL, KIND_PLURAL, type ExternalContact, type ExternalKind } from "@/lib/external-labels";
import { ExternalProfileCard } from "@/components/external-profile-card";
import { api, Contact, Empty } from "@/components/team-directory";
import { ContactTransactions } from "@/components/external-costs";

/* الجهات الخارجية في صفحة مستقلة عن فريق العمل (ليسوا موظفين ولا يدخلون التطبيق): تبويبان «الموردين» و«متعاونين»،
   ببطاقات مربعة كبطاقات الموظفين. الإضافة والتعديل والمبالغ لمن يدير المستخدمين. */

const count = (n: number, kind: ExternalKind) => {
  const [one, two, few, many] = kind === "supplier" ? ["مورد واحد", "موردان", "موردين", "مورداً"] : ["متعاون واحد", "متعاونان", "متعاونين", "متعاوناً"];
  return n === 0 ? `لا ${KIND_PLURAL[kind]} بعد` : n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`;
};

/** بند مكتبة للربط بالمورد (الاسم والفئة فقط) */
export type LibraryItem = { id: string; description: string; category: string };

export function ExternalDirectory({ externals, canAdd, catalog = [], canCosts = false }: { externals: ExternalContact[]; canAdd: boolean; catalog?: LibraryItem[]; canCosts?: boolean }) {
  const [tab, setTab] = useState<ExternalKind>("supplier");
  // الملف المفتوح، والمحرر (null مغلق، "new" جديد، أو الجهة المراد تعديلها)
  const [view, setView] = useState<ExternalContact | null>(null);
  const [edit, setEdit] = useState<ExternalContact | "new" | null>(null);
  const shown = externals.filter((c) => c.kind === tab);
  const supplier = tab === "supplier";

  return (
    <div>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="type-large-title">الجهات الخارجية</h1>
          <p className="mt-1 text-sm text-muted-foreground">إدارة الموردين والفنيين المتعاونين</p>
        </div>
        {canAdd && (
          <Button size="action" aria-label={supplier ? "إضافة مورد" : "إضافة متعاون"} className="size-11 shrink-0 px-0" onClick={() => setEdit("new")}><Plus className="size-5" /></Button>
        )}
      </header>

      <SegmentedControl variant="compact" label="نوع الجهة" value={tab} onChange={setTab} className="mt-2 mb-6"
        options={[{ value: "supplier", label: "الموردين" }, { value: "freelancer", label: "متعاونين" }]} />
      <p className="sr-only" aria-live="polite">{count(shown.length, tab)}</p>

      {shown.length === 0
        ? <Empty text={canAdd ? `${count(0, tab)}. أضف ${supplier ? "مورداً" : "متعاوناً"} بزر +` : count(0, tab)} />
        : <ul aria-label={KIND_PLURAL[tab]} className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{shown.map((c) => <ExternalCard key={c.id} c={c} onOpen={() => setView(c)} />)}</ul>}

      <ExternalDialog c={view} showMoney={canAdd} catalog={catalog} canCosts={canCosts} onEdit={canAdd ? (c) => { setView(null); setEdit(c); } : undefined} onClose={() => setView(null)} />
      {canAdd && <ExternalEditor key={`ex-${edit === "new" ? `new-${tab}` : edit?.id ?? "closed"}`} c={edit} defaultKind={tab} catalog={catalog} onClose={() => setEdit(null)} />}
    </div>
  );
}

/**
 * بطاقة جهة خارجية (التصميم المربع نفسه): متعاون بحروفه الأولى وشارة برتقالية، أو مورد بأيقونة مبنى وشارة بنفسجية.
 * بلا نقطة اتصال (لا يدخلون التطبيق). الضغط يفتح ملفها الكامل؛ زرا الاتصال فوقها فيعملان مباشرة
 */
function ExternalCard({ c, onOpen }: { c: ExternalContact; onOpen: () => void }) {
  const supplier = c.kind === "supplier";
  return (
    <li className="relative flex min-w-0 flex-col items-center rounded-2xl border border-border/60 bg-card p-4 text-center hover:bg-secondary/20 has-[button[data-open]:focus-visible]:ring-2 has-[button[data-open]:focus-visible]:ring-primary/40">
      <span aria-hidden="true" className={cn("mb-2 flex size-16 items-center justify-center rounded-full text-2xl font-bold", supplier ? "bg-purple-50 text-purple-600" : "bg-orange-50 text-orange-600")}>
        {supplier ? <Building2 className="size-7" strokeWidth={1.75} /> : nameInitial(c.name)}
      </span>
      <button type="button" data-open onClick={onOpen} aria-label={`ملف ${c.name}`} className="line-clamp-1 w-full cursor-pointer text-sm font-bold outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-['']">{c.name}</button>
      <p className="line-clamp-1 w-full text-xs text-muted-foreground">{(supplier ? c.company || c.trade : c.trade) || "—"}</p>
      <span className={cn("mt-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold", KIND_BADGE[c.kind])}>{KIND_LABEL[c.kind]}</span>
      {/* تقييم الإدارة للقرار السريع دون فتح الملف؛ mb-3 يفصله عن زري الاتصال */}
      <div className="mt-2 mb-3 flex items-center justify-center gap-1.5">
        {c.rating !== null && c.rating > 0 ? (
          <>
            <Star aria-hidden="true" className="size-4 fill-yellow-400 text-yellow-400" />
            <span className="sr-only">تقييم الإدارة</span>
            <bdi dir="ltr" className="text-sm font-semibold tabular-nums text-foreground">{c.rating.toFixed(1)}</bdi>
          </>
        ) : <span className="rounded-full bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground">بلا تقييم</span>}
      </div>
      <div className="relative z-10 mt-auto w-full"><Contact m={c} size="xs" /></div>
    </li>
  );
}

/** ملف الجهة الخارجية في نافذة؛ لمن يدير المستخدمين زر تعديل داخلها */
function ExternalDialog({ c, showMoney, catalog, canCosts, onEdit, onClose }: { c: ExternalContact | null; showMoney: boolean; catalog: LibraryItem[]; canCosts: boolean; onEdit?: (c: ExternalContact) => void; onClose: () => void }) {
  return (
    <Dialog open={c !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent dir="rtl" className="max-w-sm overflow-y-auto overscroll-contain border-0 bg-transparent p-0 shadow-none" showCloseButton={false}>
        <DialogTitle className="sr-only">{c ? `ملف ${c.name}` : "ملف الجهة"}</DialogTitle>
        <DialogDescription className="sr-only">بيانات الجهة الخارجية ووسائل التواصل معها</DialogDescription>
        {c && <ExternalProfileCard c={c} showMoney={showMoney} onEdit={onEdit ? () => onEdit(c) : undefined}
          items={catalog.filter((i) => c.catalogItemIds.includes(i.id)).map((i) => i.description)}
          extra={canCosts ? <ContactTransactions key={c.id} contactId={c.id} /> : undefined} />}
      </DialogContent>
    </Dialog>
  );
}

/** إضافة جهة خارجية أو تعديلها أو حذفها (لمن يدير المستخدمين). الحقول تتبدل بالنوع: الشركة والموقع للمورد، وتكلفة الزيارة للمتعاون */
function ExternalEditor({ c, defaultKind, catalog, onClose }: { c: ExternalContact | "new" | null; defaultKind: ExternalKind; catalog: LibraryItem[]; onClose: () => void }) {
  const router = useRouter();
  const editing = c && c !== "new" ? c : null;
  const [kind, setKind] = useState<ExternalKind>(editing?.kind ?? defaultKind);
  const [v, setV] = useState({
    name: editing?.name ?? "", trade: editing?.trade ?? "", company: editing?.company ?? "", phone: editing?.phone ?? "", location: editing?.location ?? "",
    visitCost: editing?.visitCost != null ? String(editing.visitCost) : "", dues: editing?.dues ? String(editing.dues) : "",
    availability: editing?.availability ?? "available", rating: editing?.rating != null ? String(editing.rating) : "", history: editing?.history.join("\n") ?? "", note: editing?.note ?? "",
  });
  // بنود المكتبة المرتبطة (للمورد)؛ المحذوف من المكتبة يسقط تلقائياً
  const [linked, setLinked] = useState<LibraryItem[]>(() => catalog.filter((i) => editing?.catalogItemIds.includes(i.id)));
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const supplier = kind === "supplier";
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV({ ...v, [k]: e.target.value });
  async function run(what: "save" | "delete") {
    setBusy(what); setErr(null);
    try {
      const body = { ...v, kind, history: v.history.split("\n").map((x) => x.trim()).filter(Boolean),
        company: supplier ? v.company : "", location: supplier ? v.location : "", visitCost: supplier ? "" : v.visitCost,
        catalogItemIds: supplier ? linked.map((i) => i.id) : [] };
      if (what === "delete") await api(`/api/external-contacts/${editing!.id}`, "DELETE");
      else await (editing ? api(`/api/external-contacts/${editing.id}`, "PATCH", body) : api("/api/external-contacts", "POST", body));
      toast.success(what === "delete" ? "حُذفت الجهة" : editing ? "حُفظت التعديلات" : supplier ? "أُضيف المورد" : "أُضيف المتعاون");
      onClose(); router.refresh();
    } catch (x) { setErr((x as Error).message); setBusy(null); }
  }
  const lbl = "mb-1.5 block text-sm font-medium";
  const input = (k: keyof typeof v, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div><label htmlFor={`ex-${k}`} className={lbl}>{label}</label><input id={`ex-${k}`} className={fieldClassName} value={v[k]} onChange={set(k)} {...extra} /></div>
  );
  const money: React.InputHTMLAttributes<HTMLInputElement> = { inputMode: "decimal", dir: "ltr", className: `${fieldClassName} text-right`, placeholder: "0" };
  return (
    <Dialog open={c !== null} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={!!busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">{editing ? "تعديل الجهة" : "جهة خارجية جديدة"}</DialogTitle>
          <DialogDescription>فني متعاون يُستدعى عند الحاجة، أو مورد. بلا حساب في التطبيق.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); void run("save"); }}>
          <DialogBody className="space-y-4 px-6 pb-2">
            <SegmentedControl label="نوع الجهة" value={kind} onChange={setKind} className="w-full [&>button]:flex-1"
              options={[{ value: "freelancer", label: "متعاون" }, { value: "supplier", label: "مورد" }]} />
            {input("name", supplier ? "اسم المسؤول أو المورد" : "الاسم", { required: true, maxLength: 100, autoFocus: true })}
            {supplier && input("company", "اسم الشركة", { maxLength: 100, placeholder: "شركة …" })}
            {input("trade", supplier ? "التخصص (مجال التوريد)" : "المهنة", { maxLength: 80, placeholder: supplier ? "قطع غيار" : "فني كهرباء" })}
            {supplier && (
              <div>
                <label htmlFor="ex-items" className={lbl}>ربط ببنود المكتبة</label>
                {catalog.length === 0
                  ? <p className="rounded-xl bg-muted/50 px-3.5 py-3 text-sm text-muted-foreground">مكتبة البنود فارغة. أضف بنوداً من صفحة عروض الأسعار ← مكتبة البنود.</p>
                  : <MultiCombobox id="ex-items" items={catalog} selected={linked} onChange={setLinked} aria-describedby="ex-items-hint"
                      getKey={(i) => i.id} getLabel={(i) => i.description} getSearchText={(i) => [i.description, i.category]}
                      renderItem={(i) => <span className="flex min-w-0 flex-col"><span className="truncate">{i.description}</span>{i.category && <span className="truncate text-xs text-muted-foreground">{i.category}</span>}</span>}
                      placeholder="ابحث في المكتبة: مكائن، سكك…" emptyText="لا يوجد بند بهذا الاسم" />}
                <p id="ex-items-hint" className="mt-1.5 text-xs text-muted-foreground">البنود التي يوفّرها هذا المورد.</p>
              </div>
            )}
            {input("phone", "الجوال", { type: "tel", inputMode: "tel", dir: "ltr", className: `${fieldClassName} text-right`, placeholder: "05XXXXXXXX", maxLength: 30 })}
            <div className="grid grid-cols-2 gap-3">
              {supplier ? input("location", "الموقع", { maxLength: 100 }) : input("visitCost", "تكلفة الزيارة (⃁)", money)}
              {input("dues", "المستحقات المعلّقة (⃁)", money)}
            </div>
            <div><label htmlFor="ex-availability" className={lbl}>حالة التوفر</label>
              <select id="ex-availability" className={fieldClassName} value={v.availability} onChange={set("availability")}>
                {AVAILABILITIES.map((a) => <option key={a} value={a}>{AVAILABILITY_LABEL[a]}</option>)}
              </select></div>
            <div><span className={lbl} aria-hidden="true">تقييم الإدارة</span>
              <StarRating label="تقييم الإدارة" value={v.rating === "" ? null : Number(v.rating)} onChange={(r) => setV({ ...v, rating: r == null ? "" : String(r) })} /></div>
            <div><label htmlFor="ex-history" className={lbl}>{supplier ? "التعاملات السابقة" : "المواقع السابقة"} <span className="text-xs font-normal text-muted-foreground">(سطر لكل واحد)</span></label>
              <textarea id="ex-history" rows={3} className={`${fieldClassName} resize-y py-2.5`} value={v.history} onChange={set("history")} placeholder={supplier ? "توريد مكائن…" : "عمارة الياسمين"} /></div>
            <div><label htmlFor="ex-note" className={lbl}>ملاحظات إدارية</label>
              <textarea id="ex-note" rows={2} maxLength={500} className={`${fieldClassName} resize-y py-2.5`} value={v.note} onChange={set("note")} placeholder="يفضّل التواصل بعد الرابعة عصراً" /></div>
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="flex shrink-0 flex-col gap-2 px-6 pt-3 pb-6">
            <Button type="submit" disabled={!!busy || !v.name.trim()} className="h-11 w-full rounded-xl text-base font-bold">
              {busy === "save" && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy === "save" ? "جارٍ الحفظ…" : editing ? "حفظ التعديلات" : "إضافة"}
            </Button>
            {editing && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button type="button" disabled={!!busy} className="press-feedback flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-red-50 font-medium text-red-600 hover:bg-red-100 disabled:opacity-50"><Trash2 className="size-4" />حذف الجهة</button>
                </AlertDialogTrigger>
                <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
                  <AlertDialogTitle className="text-lg font-bold">حذف «{editing.name}»؟</AlertDialogTitle>
                  <AlertDialogDescription className="text-sm text-muted-foreground">تُحذف من القائمة نهائياً مع بياناتها وتعاملاتها المسجلة.</AlertDialogDescription>
                  <div className="flex flex-col gap-2">
                    <Button type="button" size="lg" disabled={!!busy} onClick={() => void run("delete")} className="min-h-11 w-full rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700">{busy === "delete" ? "جارٍ الحذف…" : "حذف"}</Button>
                    <AlertDialogCancel asChild><Button type="button" variant="secondary" size="lg" className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
                  </div>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

