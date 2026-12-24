"use client";

import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "cn";
import { ChevronLeft, Clock, Download, Eye, FileText, Image as ImageIcon, Loader2, MapPin, Paperclip, Pencil, Plus, Trash, TriangleAlert, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
  Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { fieldClassName } from "@/components/ui/field";
import { countdownLabel, gregorianLabel, hijriLabel } from "@/lib/support-shift";
import type { Support, SupportProof, SupportStatus } from "@/lib/civil-defense";

type VisitStatus = SupportStatus;
/** المحفوظ رابطه في الخادم؛ والمختار حديثاً (file) رابط blob للمعاينة إلى أن يُحفظ */
type Proof = SupportProof & { file?: File };
type Visit = Omit<Support, "proof"> & { proof?: Proof };
const MAX_PROOF = 8 * 1024 * 1024;   // مثل الخادم (lib/civil-defense.ts)
const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

const SHIFT_WINDOW = "من 9:00 صباحاً إلى 9:00 صباحاً من اليوم التالي";
const sizeLabel = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} ك.ب` : `${(n / 1024 / 1024).toFixed(1)} م.ب`);

/** طلب إلى الخادم: يعيد الرد أو يرمي رسالة الخطأ كما أرسلها الخادم */
async function api<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
  return j as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const fieldsOf = (v: Visit) => ({ iso: v.iso, agent: v.agent, amount: v.amount, center: v.center, status: v.status, paid: v.paid });
const uploadProof = (id: string, file: File) => {
  const form = new FormData();
  form.append("file", file);
  return api<{ support: Visit }>(`/api/civil-defense/${id}/proof`, { method: "PUT", body: form }).then((r) => r.support);
};
const errText = (x: unknown) => (x instanceof Error ? x.message : "تعذّر الحفظ");
const Spinner = () => <Loader2 aria-hidden="true" className="size-4 animate-spin motion-reduce:animate-none" />;

const STATUS: Record<VisitStatus, [string, string]> = {
  scheduled: ["مجدولة", "bg-blue-50 text-blue-700"],
  done: ["مكتملة", "bg-green-100 text-green-700"],
  missed: ["لم تتم", "bg-red-100 text-red-700"],
};
const pill = "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs";
const lbl = "mb-1.5 block text-sm font-medium";

function StatusBadge({ status }: { status: VisitStatus }) {
  return <span className={`${pill} font-semibold ${STATUS[status][1]}`}>{STATUS[status][0]}</span>;
}

/** البدل: «غير مدفوع» يبرز بالكهرماني، و«مدفوع» هادئ بالأخضر. المجدولة لم تُنفَّذ بعد فلا حالة دفع لها */
function Allowance({ v }: { v: Visit }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="font-semibold"><bdi dir="ltr" className="tabular-nums">{v.amount}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span></span>
      {v.status === "done" && (v.paid
        ? <span className={`${pill} bg-green-50 font-medium text-green-700`}>مدفوع</span>
        : <span className={`${pill} bg-amber-100 font-bold text-amber-800`}>غير مدفوع</span>)}
    </span>
  );
}

function Avatar({ name, size = "size-8 text-sm" }: { name: string; size?: string }) {
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary ${size}`}>
      {name.trim().charAt(0)}
    </span>
  );
}

/**
 * initial: المساندات من قاعدة البيانات. كل تغيير يُرسل إلى الخادم ويُنتظر رده قبل تحديث الواجهة،
 * ثم router.refresh() يعيد قراءة الصفحة من الخادم فتطابق القائمة ما حُفظ فعلاً.
 * isManager: يحدده الخادم من دور المستخدم (المدير)؛ وحده يرى خيار الحذف. canEdit: الجدولة والتعديل والإثبات
 */
export function CivilDefenseBoard({ initial, isManager = false, canEdit = false }: { initial: Visit[]; isManager?: boolean; canEdit?: boolean }) {
  const router = useRouter();
  const [visits, setVisits] = useState(initial);
  // بيانات جديدة من الخادم (بعد router.refresh) تحل محل النسخة المحلية
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) { setSeen(initial); setVisits(initial); }
  // النوافذ تحفظ معرّف المساندة فقط وتقرأ سجلها الحي من القائمة: حذف الإثبات يظهر فيها فوراً،
  // ولا يُعاد حفظ نسخة قديمة ما زال فيها الإثبات المحذوف
  const [editingId, setEditingId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const byId = (id: string | null) => (id ? visits.find((v) => v.id === id) ?? null : null);
  const editing = byId(editingId), uploading = byId(uploadingId), deleting = byId(deletingId);
  const setEditing = (v: Visit | null) => setEditingId(v?.id ?? null);
  const setUploading = (v: Visit | null) => setUploadingId(v?.id ?? null);
  const setDeleting = (v: Visit | null) => setDeletingId(v?.id ?? null);
  // العارض قد يعرض ملفاً لم يُحفظ بعد (من نموذج التعديل)، فيأخذ نسخة للعرض فقط
  const [viewing, setViewing] = useState<Visit | null>(null);
  const [countdown, setCountdown] = useState("");
  // بدأت المناوبة (9:00 صباح يومها)؟ يُحسب بعد التحميل لتطابق العرض الأول
  const [started, setStarted] = useState(false);
  const centers = [...new Set(visits.map((v) => v.center).filter(Boolean))];
  // سجل كما أعاده الخادم: يحل محل القديم أو يُضاف
  const put = (v: Visit) => setVisits((rows) => (rows.some((r) => r.id === v.id) ? rows.map((r) => (r.id === v.id ? v : r)) : [...rows, v]));
  const saved = (msg: string) => { toast.success(msg); router.refresh(); };

  async function addVisit(input: Pick<Visit, "iso" | "agent" | "amount" | "center">) {
    const { support } = await api<{ support: Visit }>("/api/civil-defense", json("POST", input));
    put(support);
    saved("جُدولت المساندة");
  }
  async function saveVisit(v: Visit) {
    let support = (await api<{ support: Visit }>(`/api/civil-defense/${v.id}`, json("PATCH", fieldsOf(v)))).support;
    if (v.proof?.file) support = await uploadProof(v.id, v.proof.file);
    put(support);
    saved("حُفظ التعديل");
  }
  async function saveProof(v: Visit, file: File) {
    put(await uploadProof(v.id, file));
    saved("رُفع الإثبات");
  }
  async function removeProof(v: Visit) {
    try {
      const { support } = await api<{ support: Visit }>(`/api/civil-defense/${v.id}/proof`, { method: "DELETE" });
      put(support);
      saved("حُذف الإثبات");
    } catch (x) { toast.error(errText(x)); }
  }

  const upcoming = visits.filter((v) => v.status === "scheduled").sort((a, b) => a.iso.localeCompare(b.iso));
  const archive = visits.filter((v) => v.status !== "scheduled").sort((a, b) => b.iso.localeCompare(a.iso));
  const next = upcoming[0];

  useEffect(() => {
    if (!next) return;
    const tick = () => { setCountdown(countdownLabel(next.iso, Date.now())); setStarted(Date.now() >= new Date(`${next.iso}T09:00:00+03:00`).getTime()); };
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [next]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="type-large-title">مساندة الدفاع المدني</h1>
          <p className="mt-1 text-sm text-muted-foreground">إرسال مندوب إلى مقر الدفاع المدني لمناوبة 24 ساعة.</p>
        </div>
        {canEdit && <ScheduleDialog centers={centers} onAdd={addVisit} />}
      </header>

      {/* بطاقة الموعد القادم: كل النصوص من بداية السطر (اليمين)، والتعديل أيقونة في الزاوية */}
      <section aria-labelledby="next-shift" className="relative rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5">
        <p className="text-sm font-medium text-muted-foreground">الموعد القادم</p>
        {next ? (
          <>
            <button type="button" aria-label="تعديل الموعد القادم" onClick={() => setEditing(next)}
              className="press-feedback absolute end-3 top-3 flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-black/5 hover:text-foreground">
              <Pencil className="size-[18px]" />
            </button>
            <h2 id="next-shift" className="mt-1 text-2xl font-bold leading-snug">{hijriLabel(next.iso)}</h2>
            <p className="text-base text-muted-foreground">الموافق {gregorianLabel(next.iso)}</p>
            <p className="mt-5 min-h-10 text-3xl font-bold tracking-tight text-orange-600" aria-live="polite">{countdown}</p>
            <div className="mt-6 grid gap-5 border-t border-border/50 pt-5 sm:grid-cols-2">
              <div className="flex items-center gap-3">
                <Avatar name={next.agent} size="size-11 text-base" />
                <div>
                  <p className="text-xs text-muted-foreground">المندوب المعيّن</p>
                  <p className="font-semibold">{next.agent}</p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-orange-50 text-orange-600"><Clock className="size-5" /></span>
                <div>
                  <p className="text-xs text-muted-foreground">وقت المناوبة</p>
                  <p className="font-medium">{SHIFT_WINDOW}</p>
                </div>
              </div>
            </div>
            <p className="mt-4 flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin aria-hidden="true" className="size-4 shrink-0" />
              {next.center ? <span><span className="sr-only">مركز المساندة: </span>{next.center}</span> : <span>مركز المساندة غير محدد</span>}
            </p>
            {/* الإثبات يُرفع بعد بدء المناوبة فقط */}
            {started && (
              next.proof?.url ? (
                <div className="mt-5 flex items-center gap-2">
                  <button type="button" onClick={() => setViewing(next)} className="press-feedback inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary/10 px-4 text-sm font-semibold text-primary hover:bg-primary/15">
                    <Paperclip className="size-4" />عرض الإثبات
                  </button>
                  {canEdit && <Button type="button" variant="secondary" className="min-h-11 rounded-xl px-4 font-semibold" onClick={() => setUploading(next)}>استبدال</Button>}
                </div>
              ) : canEdit && (
                <Button type="button" variant="secondary" className="mt-5 min-h-11 w-full rounded-xl font-semibold" onClick={() => setUploading(next)}>
                  <Upload data-icon="inline-start" />رفع الإثبات
                </Button>
              )
            )}
          </>
        ) : (
          <h2 id="next-shift" className="mt-1 text-2xl font-bold">لا توجد مساندة قادمة</h2>
        )}
      </section>

      {/* قائمة واحدة مقسّمة: المجدولة ثم السجل */}
      <section aria-label="المساندات" className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
        <ListSection title="المساندات المجدولة" visits={upcoming} empty="لا توجد مساندات مجدولة." actions={{ onOpen: setEditing, onUpload: canEdit ? setUploading : undefined, onView: setViewing }} />
        <ListSection title="السجل" visits={archive} empty="لا توجد مساندات سابقة." columns
          actions={{ onOpen: setEditing, onUpload: canEdit ? setUploading : undefined, onView: setViewing }} />
      </section>

      <EditDialog visit={editing} centers={centers} canEdit={canEdit} onClose={() => setEditing(null)} onSave={async (v) => { await saveVisit(v); setEditing(null); }}
        onRemoveProof={removeProof} onView={setViewing} onDelete={isManager ? setDeleting : undefined} />
      <ProofDialog visit={uploading} onClose={() => setUploading(null)} onSave={async (v, file) => { await saveProof(v, file); setUploading(null); }} onRemoveProof={removeProof} />
      <ProofViewer visit={viewing} onClose={() => setViewing(null)} />
      {isManager && (
        // تُغلق النافذة بعد أن يؤكد الخادم الحذف فقط
        <DeleteDialog visit={deleting} onClose={() => setDeleting(null)}
          onDeleted={(v) => { setVisits((rows) => rows.filter((r) => r.id !== v.id)); setDeleting(null); setEditing(null); saved("حُذفت المساندة"); }} />
      )}
    </div>
  );
}

type RowActions = { onOpen: (v: Visit) => void; onUpload?: (v: Visit) => void; onView: (v: Visit) => void };

function ListSection({ title, visits, empty, actions, columns = false }: { title: string; visits: Visit[]; empty: string; actions: RowActions; columns?: boolean }) {
  const { onOpen } = actions;
  const id = `sec-${title}`;
  return (
    <div role="group" aria-labelledby={id}>
      <h2 id={id} className="border-b border-border/40 bg-secondary/40 px-5 py-2 text-xs font-semibold text-muted-foreground">{title} ({visits.length})</h2>
      {visits.length === 0 ? (
        <p className="px-5 py-5 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <>
        {columns && (
          <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_6rem_minmax(0,1fr)_6.5rem_1rem] gap-4 border-b border-border/40 px-5 py-2 text-xs text-muted-foreground md:grid">
            <span>التاريخ</span><span>المندوب</span><span>الحالة</span><span>البدل</span><span>مستند الإثبات</span><span />
          </div>
        )}
        <ul className="divide-y divide-border/40 border-b border-border/40 last:border-b-0">
          {visits.map((v) => {
            const date = `${hijriLabel(v.iso)} الموافق ${gregorianLabel(v.iso)}`;
            return (
              <li key={v.id} className="relative flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/50 has-[button[data-row]:focus-visible]:bg-muted/50 md:grid md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_6rem_minmax(0,1fr)_6.5rem_1rem] md:gap-4">
                {/* الصف كله يفتح نافذة التعديل */}
                <button type="button" data-row onClick={() => onOpen(v)} aria-label={`فتح مساندة ${v.agent} في ${date}`}
                  className="absolute inset-0 outline-none" />
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{hijriLabel(v.iso)}</p>
                  <p className="text-xs text-muted-foreground">الموافق {gregorianLabel(v.iso)}{v.center && <> · {v.center}</>}</p>
                  {/* على الجوال: المندوب والبدل والإثبات تحت التاريخ */}
                  <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm md:hidden">
                    <span className="inline-flex items-center gap-1.5"><Avatar name={v.agent} size="size-6 text-xs" />{v.agent}</span>
                    <Allowance v={v} />
                    <ProofControl v={v} date={date} actions={actions} />
                  </p>
                </div>
                <span className="hidden min-w-0 items-center gap-2 md:inline-flex"><Avatar name={v.agent} /><span className="truncate">{v.agent}</span></span>
                <span className="shrink-0"><StatusBadge status={v.status} /></span>
                <span className="hidden md:block"><Allowance v={v} /></span>
                <span className="hidden shrink-0 md:block"><ProofControl v={v} date={date} actions={actions} /></span>
                <ChevronLeft aria-hidden="true" className="size-4 shrink-0 justify-self-center text-muted-foreground/60" />
              </li>
            );
          })}
        </ul>
        </>
      )}
    </div>
  );
}

function ScheduleDialog({ centers, onAdd }: { centers: string[]; onAdd: (v: Pick<Visit, "iso" | "agent" | "amount" | "center">) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [iso, setIso] = useState("");
  const [center, setCenter] = useState("");
  const [agent, setAgent] = useState("");
  const [amount, setAmount] = useState("500");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!iso || !agent.trim() || busy) return;
    setBusy(true);
    try {
      await onAdd({ iso, agent: agent.trim(), amount: amount.trim() || "0", center: center.trim() });
      setIso(""); setAgent(""); setAmount("500"); setCenter(""); setOpen(false);
    } catch (x) { toast.error(errText(x)); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
      <DialogTrigger asChild>
        <Button size="action"><Plus data-icon="inline-start" />جدولة مساندة</Button>
      </DialogTrigger>
      <DialogContent dir="rtl" className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">جدولة مساندة</DialogTitle>
          <DialogDescription>موعد جديد لإرسال مندوب إلى مقر الدفاع المدني لمدة 24 ساعة.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogBody className="-mx-1 space-y-4 px-1 pb-1">
            <div>
              <label className={lbl} htmlFor="shift-date">التاريخ الميلادي</label>
              <input id="shift-date" type="date" required className={fieldClassName} value={iso} onChange={(e) => setIso(e.target.value)} />
              {iso && <p className="mt-1.5 text-xs text-muted-foreground">الموافق هجرياً: {hijriLabel(iso)}</p>}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lbl} htmlFor="shift-agent">المندوب</label><input id="shift-agent" required placeholder="اسم الموظف" className={fieldClassName} value={agent} onChange={(e) => setAgent(e.target.value)} /></div>
              <div><label className={lbl} htmlFor="shift-amount">البدل (⃁)</label><input id="shift-amount" dir="ltr" inputMode="decimal" className={`${fieldClassName} text-right tabular-nums`} value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
            </div>
            <CenterField id="shift-center" value={center} onChange={setCenter} centers={centers} />
          </DialogBody>
          <DialogFooter className="sm:flex-col">
            <Button type="submit" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-bold">{busy ? <><Spinner />جارٍ الحفظ…</> : "حفظ الموعد"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** نافذة المساندة: كل إجراءاتها في مكان واحد (تعديل، عرض الإثبات، والحذف للمدير بتأكيد كلمة المرور) */
function EditDialog({ visit, centers, canEdit, onClose, onSave, onView, onDelete, onRemoveProof }: {
  visit: Visit | null; centers: string[]; canEdit: boolean; onClose: () => void; onSave: (v: Visit) => Promise<void>;
  onView: (v: Visit) => void; onDelete?: (v: Visit) => void; onRemoveProof: (v: Visit) => void;
}) {
  const [draft, setDraft] = useState<Visit | null>(visit);
  const [busy, setBusy] = useState(false);
  // يُعاد ملء النموذج عند فتحه على مساندة أخرى
  const [seenId, setSeenId] = useState<string | null>(visit?.id ?? null);
  if ((visit?.id ?? null) !== seenId) { setSeenId(visit?.id ?? null); setDraft(visit); }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft?.iso || !draft.agent.trim() || busy) return;
    setBusy(true);
    try { await onSave({ ...draft, agent: draft.agent.trim(), amount: draft.amount.trim() || "0", center: draft.center.trim() }); }
    catch (x) { toast.error(errText(x)); }
    finally { setBusy(false); }
  }
  return (
    <Dialog open={visit !== null} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">المساندة</DialogTitle>
          <DialogDescription>{visit ? `${hijriLabel(visit.iso)} · ${visit.agent}${visit.center ? ` · ${visit.center}` : ""}` : ""}</DialogDescription>
        </DialogHeader>
        {draft && (
          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4">
            {/* بلا صلاحية التعديل: عرض فقط */}
            <DialogBody className="-mx-1 px-1 pb-1">
              <fieldset disabled={!canEdit || busy} className="min-w-0 space-y-4">
              <div>
                <label className={lbl} htmlFor="edit-status">الحالة</label>
                <Select id="edit-status" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as VisitStatus })}>
                  <option value="scheduled">مجدولة</option>
                  <option value="done">مكتملة</option>
                  <option value="missed">لم تتم</option>
                </Select>
              </div>
              <div>
                <label className={lbl} htmlFor="edit-date">التاريخ الميلادي</label>
                <input id="edit-date" type="date" required className={fieldClassName} value={draft.iso} onChange={(e) => setDraft({ ...draft, iso: e.target.value })} />
                {draft.iso && <p className="mt-1.5 text-xs text-muted-foreground">الموافق هجرياً: {hijriLabel(draft.iso)}</p>}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className={lbl} htmlFor="edit-agent">المندوب</label><input id="edit-agent" required className={fieldClassName} value={draft.agent} onChange={(e) => setDraft({ ...draft, agent: e.target.value })} /></div>
                <div><label className={lbl} htmlFor="edit-amount">البدل (⃁)</label><input id="edit-amount" dir="ltr" inputMode="decimal" className={`${fieldClassName} text-right tabular-nums`} value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} /></div>
              </div>
              <CenterField id="edit-center" value={draft.center} onChange={(center) => setDraft({ ...draft, center })} centers={centers} />
              {draft.status === "done" && (
                <div className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-secondary/60 px-3.5">
                  <label htmlFor="edit-paid" className="text-sm font-medium">صُرف البدل للمندوب</label>
                  <Switch id="edit-paid" checked={draft.paid} onCheckedChange={(paid) => setDraft({ ...draft, paid })} />
                </div>
              )}
              {draft.status !== "scheduled" && (
                <div>
                  <p className={lbl} id="edit-proof-label">إثبات المساندة</p>
                  <ProofUploader value={draft.proof ?? null} onChange={(proof) => setDraft({ ...draft, proof: proof ?? undefined })} labelledBy="edit-proof-label"
                    onRemove={() => { setDraft({ ...draft, proof: undefined }); if (visit?.proof) onRemoveProof(visit); }} />
                </div>
              )}
              </fieldset>
            </DialogBody>
            <DialogFooter className="sm:flex-col">
              {canEdit && <Button type="submit" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-bold">{busy ? <><Spinner />جارٍ الحفظ…</> : "حفظ التعديل"}</Button>}
              {draft.proof?.url && (
                // يعرض الملف الحالي في النموذج (ولو لم يُحفظ بعد) فوق هذه النافذة
                <Button type="button" variant="secondary" size="lg" className="min-h-11 w-full rounded-xl text-base font-semibold text-primary" onClick={() => onView(draft)}>
                  <Eye data-icon="inline-start" />عرض الإثبات
                </Button>
              )}
              {onDelete && visit && (
                <button type="button" onClick={() => onDelete(visit)}
                  className="press-feedback mt-1 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl text-base font-semibold text-destructive hover:bg-red-50">
                  <Trash className="size-4" />حذف المساندة
                </button>
              )}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** مركز المساندة: نص حر مع اقتراح المراكز المستخدمة سابقاً */
function CenterField({ id, value, onChange, centers }: { id: string; value: string; onChange: (v: string) => void; centers: string[] }) {
  return (
    <div>
      <label className={lbl} htmlFor={id}>مركز المساندة</label>
      <div className="relative">
        <MapPin aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input id={id} list={`${id}-list`} autoComplete="off" placeholder="مثال: مركز العزيزية" className={`${fieldClassName} ps-10`} value={value} onChange={(e) => onChange(e.target.value)} />
      </div>
      <datalist id={`${id}-list`}>{centers.map((c) => <option key={c} value={c} />)}</datalist>
    </div>
  );
}

/** أيقونة الإثبات في القائمة: نشطة إن رُفع ملف، و«أضف إثبات» للمكتملة بلا ملف، ولا شيء قبل المناوبة */
function ProofControl({ v, date, actions }: { v: Visit; date: string; actions: RowActions }) {
  if (v.proof?.url) {
    return (
      <button type="button" onClick={() => actions.onView(v)} aria-label={`معاينة إثبات مساندة ${v.agent} في ${date}`} title={`معاينة الإثبات: ${v.proof.name}`}
        className="relative z-10 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-secondary/50 text-primary transition-colors before:absolute before:-inset-1.5 before:content-[''] hover:bg-secondary">
        <Eye className="size-4" />
      </button>
    );
  }
  const { onUpload } = actions;
  if (v.status !== "done" || !onUpload) return null;
  return (
    <button type="button" onClick={() => onUpload(v)} aria-label={`أضف إثبات مساندة ${v.agent} في ${date}`}
      className="press-feedback relative z-10 inline-flex min-h-9 items-center gap-1 rounded-full px-2.5 text-sm font-semibold text-primary hover:bg-primary/10">
      <Plus className="size-3.5" />أضف إثبات
    </button>
  );
}

/** منطقة رفع بأسلوب Apple: سحب وإفلات أو ضغط للاستعراض، مع معاينة الملف المختار */
/** onRemove: الحذف الفعلي بعد التأكيد (يُطبَّق على المساندة فوراً)؛ بدونه يُفرَّغ الحقل فقط */
function ProofUploader({ value, onChange, labelledBy, onRemove }: { value: Proof | null; onChange: (p: Proof | null) => void; labelledBy?: string; onRemove?: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function take(file: File | undefined) {
    if (!file) return;
    if (!PROOF_TYPES.includes(file.type)) { setErr("الملف يجب أن يكون صورة (JPG أو PNG أو WebP) أو PDF."); return; }
    if (file.size > MAX_PROOF) { setErr("حجم الملف أكبر من 8 م.ب."); return; }
    setErr(null);
    onChange({ url: URL.createObjectURL(file), name: file.name, type: file.type, size: file.size, file });
  }
  function onDrop(e: DragEvent) { e.preventDefault(); setDrag(false); take(e.dataTransfer.files[0]); }

  const picker = <input ref={input} type="file" accept={PROOF_TYPES.join(",")} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} />;

  if (value) {
    const isImage = value.type.startsWith("image/");
    return (
      <div className="flex items-center gap-3 rounded-2xl bg-secondary/40 p-3 ring-1 ring-black/5">
        {isImage
          // eslint-disable-next-line @next/next/no-img-element -- معاينة ملف محلي (blob) لا تمر عبر محسّن الصور
          ? <img src={value.url} alt="" className="size-14 shrink-0 rounded-xl object-cover" />
          : <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-500"><FileText className="size-6" /></span>}
        <div className="min-w-0 flex-1">
          <a href={value.url} target="_blank" rel="noreferrer" className="block truncate font-medium text-primary hover:underline" dir="auto">{value.name}</a>
          <p className="text-xs text-muted-foreground">{isImage ? "صورة" : "PDF"} · {sizeLabel(value.size)}</p>
        </div>
        <Button type="button" variant="secondary" className="min-h-9 rounded-full bg-white px-3 text-sm font-semibold shadow-sm ring-1 ring-black/5" onClick={() => input.current?.click()}>استبدال</Button>
        <button type="button" aria-label="حذف الإثبات" title="حذف الإثبات" onClick={() => setConfirmRemove(true)} className="press-feedback flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-700"><Trash className="size-4" /></button>
        {picker}
        {/* لا يُحذف الإثبات إلا بعد التأكيد */}
        <AlertDialog open={confirmRemove} onOpenChange={setConfirmRemove}>
          <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
            <AlertDialogTitle className="text-lg font-bold">حذف الإثبات؟</AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">هل أنت متأكد من حذف هذا الإثبات؟ لا يمكن التراجع عن هذا الإجراء.</AlertDialogDescription>
            <div className="flex flex-col gap-2">
              <AlertDialogAction asChild>
                <Button type="button" size="lg" className="min-h-11 w-full rounded-xl bg-destructive text-base font-bold text-white hover:bg-red-800"
                  onClick={() => { setConfirmRemove(false); (onRemove ?? (() => onChange(null)))(); }}>حذف</Button>
              </AlertDialogAction>
              <AlertDialogCancel asChild>
                <Button type="button" variant="secondary" size="lg" className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button>
              </AlertDialogCancel>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }
  return (
    <div>
      <button type="button" aria-labelledby={labelledBy} aria-describedby="proof-hint" onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
        className={`flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 ${drag ? "border-primary/60 bg-primary/5" : "border-border/50 bg-secondary/20 hover:bg-secondary/40"}`}>
        <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-white text-primary shadow-sm ring-1 ring-black/5"><Upload className="size-5" /></span>
        <span className="font-semibold">اسحب الملف هنا أو اضغط للاستعراض</span>
        <span id="proof-hint" className="inline-flex items-center gap-1 text-xs text-muted-foreground"><ImageIcon className="size-3.5" aria-hidden="true" />صورة أو PDF · حتى 8 م.ب</span>
      </button>
      {picker}
      {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
    </div>
  );
}

/** نافذة رفع الإثبات لمساندة واحدة */
function ProofDialog({ visit, onClose, onSave, onRemoveProof }: { visit: Visit | null; onClose: () => void; onSave: (v: Visit, file: File) => Promise<void>; onRemoveProof: (v: Visit) => void }) {
  const [proof, setProof] = useState<Proof | null>(visit?.proof ?? null);
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!visit || !proof?.file || busy) return;
    setBusy(true);
    try { await onSave(visit, proof.file); } catch (x) { toast.error(errText(x)); } finally { setBusy(false); }
  }
  const [seenId, setSeenId] = useState<string | null>(visit?.id ?? null);
  if ((visit?.id ?? null) !== seenId) { setSeenId(visit?.id ?? null); setProof(visit?.proof ?? null); }
  return (
    <Dialog open={visit !== null} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold" id="proof-title">رفع إثبات المساندة</DialogTitle>
          <DialogDescription>{visit ? `${hijriLabel(visit.iso)} · ${visit.agent}${visit.center ? ` · ${visit.center}` : ""}` : ""}</DialogDescription>
        </DialogHeader>
        <DialogBody className="-mx-1 px-1 pb-1">
          <ProofUploader value={proof} onChange={setProof} labelledBy="proof-title" onRemove={() => { setProof(null); if (visit?.proof) onRemoveProof(visit); }} />
        </DialogBody>
        <DialogFooter className="sm:flex-col">
          <Button type="button" size="lg" disabled={!proof?.file || busy} className="min-h-11 w-full rounded-xl text-base font-bold" onClick={save}>
            {busy ? <><Spinner />جارٍ الرفع…</> : "حفظ الإثبات"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** عارض الإثبات داخل الصفحة: صورة أو PDF في وسط النافذة، مع التحميل والإغلاق */
function ProofViewer({ visit, onClose }: { visit: Visit | null; onClose: () => void }) {
  const proof = visit?.proof;
  const isImage = proof?.type.startsWith("image/");
  return (
    <Dialog open={!!proof} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent dir="rtl" showCloseButton={false}
        overlayClassName="bg-black/40 backdrop-blur-sm supports-backdrop-filter:backdrop-blur-sm"
        className="flex max-h-[85vh] w-full flex-col gap-0 overflow-hidden rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-3xl">
        <DialogHeader className="flex-row items-center gap-2 border-b border-border/50 py-2.5 ps-5 pe-3">
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-lg font-bold">إثبات المساندة</DialogTitle>
            <DialogDescription className="truncate text-xs">
              {visit ? `${hijriLabel(visit.iso)} · ${visit.agent}${visit.center ? ` · ${visit.center}` : ""}` : ""}
              {proof && <> · <bdi dir="auto">{proof.name}</bdi></>}
            </DialogDescription>
          </div>
          {proof && (
            <a href={proof.url} download={proof.name} aria-label="تحميل الملف" title="تحميل"
              className="press-feedback flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted/50 hover:text-foreground">
              <Download className="size-5" />
            </a>
          )}
          <DialogClose asChild>
            <Button type="button" variant="secondary" className="min-h-11 min-w-11 shrink-0 rounded-full px-4 font-semibold">إغلاق</Button>
          </DialogClose>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 items-center justify-center bg-secondary/40 p-3">
          {proof && (isImage
            // eslint-disable-next-line @next/next/no-img-element -- ملف محلي (blob) لا يمر عبر محسّن الصور
            ? <img src={proof.url} alt={`إثبات مساندة ${visit?.agent ?? ""}`} className="max-h-[70vh] w-full rounded-xl object-contain" />
            : <iframe src={proof.url} title={`إثبات مساندة ${visit?.agent ?? ""}`} className="h-[70vh] w-full rounded-xl bg-white" />)}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** تأكيد الحذف: للمدير فقط، بكلمة مروره (يُتحقق منها في الخادم مع قفل المحاولات وتسجيل العملية) */
function DeleteDialog({ visit, onClose, onDeleted }: { visit: Visit | null; onClose: () => void; onDeleted: (v: Visit) => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  function close() { if (busy) return; setPassword(""); setErr(null); onClose(); }
  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (!visit || !password) return;
    setBusy(true); setErr(null);
    try {
      // الخادم يتحقق من المدير والرقم السري ويحذف في الطلب نفسه؛ الواجهة لا تتغير إلا بعد نجاحه
      await api(`/api/civil-defense/${visit.id}`, json("DELETE", { password }));
      setPassword("");
      setBusy(false);
      onDeleted(visit);
    } catch (x) {
      setErr(errText(x)); setPassword(""); setBusy(false);
      toast.error(errText(x));
      // بعد إعادة تفعيل الحقل
      requestAnimationFrame(() => field.current?.focus());
    }
  }
  return (
    <AlertDialog open={visit !== null} onOpenChange={(o) => { if (!o) close(); }}>
      <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-md" onEscapeKeyDown={(e) => { if (busy) e.preventDefault(); }}
        onOpenAutoFocus={(e) => { e.preventDefault(); field.current?.focus(); }}>
        <form onSubmit={confirm} className="space-y-4">
          <div className="flex items-start gap-3">
            <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600"><TriangleAlert className="size-5" /></span>
            <div className="min-w-0">
              <AlertDialogTitle className="text-lg font-bold">تأكيد الحذف</AlertDialogTitle>
              {visit && <p className="text-sm text-muted-foreground">مساندة {visit.agent} · {hijriLabel(visit.iso)}</p>}
            </div>
          </div>
          <AlertDialogDescription className="text-sm leading-relaxed text-foreground/80">
            هذا الإجراء لا يمكن التراجع عنه ويتطلب صلاحيات مدير. يرجى إدخال الرقم السري الخاص بك لتأكيد الحذف.
          </AlertDialogDescription>
          <div>
            <label htmlFor="delete-password" className={lbl}>الرقم السري</label>
            <input ref={field} id="delete-password" type="password" autoComplete="current-password" required readOnly={busy}
              aria-invalid={err ? true : undefined} aria-describedby={err ? "delete-error" : undefined}
              className={cn(fieldClassName, "focus-visible:border-red-500/60 focus-visible:ring-red-500/50")}
              value={password} onChange={(e) => { setPassword(e.target.value); setErr(null); }} />
            {err && <p id="delete-error" role="alert" className="mt-1.5 text-sm text-red-700">{err}</p>}
          </div>
          <div className="flex flex-col gap-2">
            <Button type="submit" size="lg" disabled={!password || busy} className="min-h-11 w-full rounded-xl bg-destructive text-base font-bold text-white hover:bg-red-800 disabled:opacity-40">
              {busy ? <><Spinner />جارٍ الحذف…</> : "تأكيد الحذف"}
            </Button>
            <AlertDialogCancel asChild>
              <Button type="button" variant="secondary" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button>
            </AlertDialogCancel>
          </div>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
