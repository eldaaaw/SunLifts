"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Camera, ChevronRight, FileDown, FilePlus2, Loader2, MapPin, MessageCircle, Phone, Play, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { ChoiceSelect } from "./ui/choice-select";
import { CompactSegment } from "./ui/compact-segment";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { fieldClassName } from "./ui/field";
import { DatePicker } from "./date-picker";
import { shrink } from "./inspection-ui";
import { pmFetch } from "./pm-client";
import { SignaturePad } from "./signature-pad";
import { nowRiyadh, slashDate } from "@/lib/dates";
import { telNumber } from "@/lib/phone";
import { completionProblem, FREQUENCY_LABEL, groupItems, MAX_ITEM_PHOTOS, PM_STATUS_LABEL, RESULT_LABEL, type PmItem, type PmPhoto, type PmVisitDetail } from "@/lib/pm-types";

const card = "rounded-3xl bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] ring-1 ring-black/5";
const tile = "press-feedback flex min-h-14 flex-1 flex-col items-center justify-center gap-1 rounded-xl bg-primary/8 px-1 text-xs font-semibold text-primary hover:bg-primary/12";
const sectionTitle = "px-4 pb-1.5 text-[13px] font-semibold text-muted-foreground";
const link = "press-feedback flex min-h-12 items-center justify-center gap-2 rounded-xl bg-secondary px-4 text-sm font-semibold hover:bg-secondary/80 disabled:opacity-50";
const bar = "sticky bottom-[var(--app-nav-clearance,0px)] z-10 -mx-4 border-t glass-surface px-4 pt-2.5 pb-3 md:mx-0 md:rounded-2xl md:border-0 md:shadow-sm md:ring-1 md:ring-black/5";
const OPTIONS: { value: "pass" | "fail"; label: string; tone: string }[] = [
  { value: "pass", label: RESULT_LABEL.pass, tone: "text-green-700" },
  { value: "fail", label: RESULT_LABEL.fail, tone: "text-red-700" },
];
const NONE = "none";
type Perms = { manage: boolean; quote: boolean; viewQuote: boolean };

/** صفحة زيارة الصيانة الوقائية، للجوال أولاً: قبل البدء، ثم الفحص والتوقيع، ثم النتيجة للقراءة. الصفحة تعيد تركيبها عند تغيّر الحالة (key) */
export function PmVisitExecution({ visit: v, today, technicians, perms }: { visit: PmVisitDetail; today: string; technicians: { id: string; name: string }[]; perms: Perms }) {
  const tel = telNumber(v.clientPhone);
  const hasMap = /^https?:\/\//i.test(v.mapUrl);
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        {/* تنقل كامل عمداً (لا Link) ليعمل تنبيه «نتائج غير محفوظة» عند المغادرة */}
        <a href="/pm" className="press-feedback -ms-2 inline-flex min-h-11 items-center gap-0.5 rounded-full pe-3 ps-1 text-[17px] text-primary hover:bg-black/5"><ChevronRight aria-hidden="true" className="size-6" />الصيانة الوقائية</a>
        <h1 className="type-large-title mt-1">{v.title}</h1>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {FREQUENCY_LABEL[v.frequency]}
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${v.status === "completed" ? "bg-green-100 text-green-700" : v.status === "in_progress" ? "bg-amber-100 text-amber-800" : "bg-blue-50 text-blue-700"}`}>{PM_STATUS_LABEL[v.status]}</span>
          {v.status !== "completed" && v.date < today && <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">متأخرة</span>}
        </p>
      </header>

      <section aria-labelledby="pm-site">
        <h2 id="pm-site" className={sectionTitle}>الموقع</h2>
        <div className={`${card} space-y-1 p-4 text-sm text-muted-foreground`}>
          <p className="text-lg font-bold leading-snug text-foreground">{v.siteName || v.clientName || "—"}</p>
          {v.siteName && v.clientName && <p>{v.clientName}</p>}
          {v.internalName && <p>{v.internalName}</p>}
          {v.address && <p className="flex gap-1"><MapPin aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />{v.address}</p>}
          <p className="flex items-center gap-1"><CalendarClock aria-hidden="true" className="size-3.5" />{slashDate(v.date)}{v.date !== v.dueDate && ` (الموعد الأصلي ${slashDate(v.dueDate)})`}</p>
          <p className="flex items-center gap-1"><UserRound aria-hidden="true" className="size-3.5" />{v.technicianName || v.assignedName || "بلا فني"}</p>
          {(tel.length >= 7 || hasMap) && (
            <div className="flex gap-2 pt-2">
              {tel.length >= 7 && <a href={`tel:${tel}`} className={tile} aria-label={`اتصال ${v.clientPhone}`}><Phone aria-hidden="true" className="size-5" />اتصال</a>}
              {hasMap && <a href={v.mapUrl} target="_blank" rel="noreferrer" className={tile}><MapPin aria-hidden="true" className="size-5" />فتح في الخرائط</a>}
            </div>
          )}
          {v.scheduleNotes && <p className="mt-2 whitespace-pre-wrap rounded-xl bg-amber-50 px-3 py-2 text-amber-950">{v.scheduleNotes}</p>}
        </div>
      </section>

      {v.status === "scheduled" && <Scheduled v={v} today={today} technicians={technicians} canManage={perms.manage} />}
      {v.status === "in_progress" && (perms.manage ? <Checklist v={v} /> : <Results v={v} />)}
      {v.status === "completed" && <Completed v={v} perms={perms} />}
    </div>
  );
}

/* ---------- قبل البدء ---------- */
function Scheduled({ v, today, technicians, canManage }: { v: PmVisitDetail; today: string; technicians: { id: string; name: string }[]; canManage: boolean }) {
  const router = useRouter();
  const [date, setDate] = useState(v.date);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function act(body: object, message: string) {
    setBusy(true); setErr(null);
    try { await pmFetch(`/api/pm/visits/${v.id}`, "PATCH", { ...body, version: v.version }); toast.success(message); router.refresh(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const early = v.date > today;
  const techs = v.assignedTo && !technicians.some((t) => t.id === v.assignedTo) ? [...technicians, { id: v.assignedTo, name: v.assignedName }] : technicians;
  return (
    <>
      <section aria-labelledby="pm-preview">
        <h2 id="pm-preview" className={sectionTitle}>ما سيُفحص</h2>
        <div className={`${card} space-y-3 p-4 text-[15px]`}>
          <p>{v.preview.elevators.length ? v.preview.elevators.join("، ") : "لا مصاعد مسجلة: قائمة فحص واحدة للموقع"}</p>
          <ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">{v.preview.checks.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
      </section>
      {canManage && (
        <section aria-labelledby="pm-plan">
          <h2 id="pm-plan" className={sectionTitle}>الموعد والفني</h2>
          <div className={`${card} grid gap-4 p-4 sm:grid-cols-2`}>
            <div>
              <label htmlFor="pv-date" className="mb-1.5 block text-sm font-semibold">الموعد</label>
              <DatePicker id="pv-date" value={date} onChange={setDate} min={today} disabled={busy} />
              {date !== v.date && <Button type="button" variant="secondary" className="mt-2 w-full rounded-xl" disabled={busy} onClick={() => void act({ action: "reschedule", date }, "تغيّر الموعد")}>حفظ الموعد</Button>}
            </div>
            <div>
              <label htmlFor="pv-tech" className="mb-1.5 block text-sm font-semibold">الفني</label>
              <ChoiceSelect id="pv-tech" value={v.assignedTo ?? NONE} disabled={busy} onValueChange={(t) => void act({ action: "assign", assignedTo: t === NONE ? null : t }, "تغيّر التكليف")}
                options={[{ value: NONE, label: "بلا فني محدد" }, ...techs.map((t) => ({ value: t.id, label: t.name }))]} />
            </div>
          </div>
        </section>
      )}
      {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      {!v.live && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">جدول الصيانة موقوف أو عقده غير فعّال، فلا تبدأ الزيارة.</p>}
      {canManage && v.live && (
        <div className={bar}>
          {early && <p className="mb-2 text-sm text-muted-foreground">تبدأ الزيارة في موعدها. لتنفيذها الآن غيّر الموعد إلى اليوم.</p>}
          <Button type="button" size="lg" disabled={busy || early} className="w-full rounded-xl text-base font-bold" onClick={() => void act({ action: "start" }, "بدأت الزيارة")}>
            {busy ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Play data-icon="inline-start" />}بدء الزيارة
          </Button>
        </div>
      )}
    </>
  );
}

/* ---------- الفحص ---------- */
function Checklist({ v }: { v: PmVisitDetail }) {
  const router = useRouter();
  const [items, setItems] = useState<PmItem[]>(v.items);
  const [notes, setNotes] = useState(v.notes);
  const [version, setVersion] = useState(v.version);
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [signing, setSigning] = useState(false);
  const [finished, setFinished] = useState(false);

  const body = useMemo(() => ({ notes, items: items.map((i) => ({ id: i.id, result: i.result, note: i.note })) }), [items, notes]);
  const state = JSON.stringify(body);
  const [snap, setSnap] = useState(state);
  const dirty = snap !== state && !finished;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (id: string, change: (i: PmItem) => Partial<PmItem>) => setItems((l) => l.map((i) => (i.id === id ? { ...i, ...change(i) } : i)));
  const done = items.filter((i) => i.result !== "pending").length;
  const failed = items.filter((i) => i.result === "fail").length;
  const problem = completionProblem(items);

  async function save() {
    setBusy(true); setErr(null);
    try {
      const r = await pmFetch<{ version: number }>(`/api/pm/visits/${v.id}`, "PATCH", { action: "save", version, ...body });
      setVersion(r.version); setSnap(state); toast.success("حُفظت النتائج");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <>
      <fieldset disabled={busy} className="min-w-0 space-y-6 border-0 p-0">
        {groupItems(items).map((g, gi) => (
          <section key={g.label} aria-labelledby={`pm-g${gi}`}>
            <div className="flex items-baseline justify-between gap-2 px-4 pb-1.5">
              <h2 id={`pm-g${gi}`} className="text-[13px] font-semibold text-muted-foreground">{g.label}</h2>
              <p className="text-[13px] font-semibold tabular-nums text-muted-foreground">{g.items.filter((i) => i.result !== "pending").length} من {g.items.length}</p>
            </div>
            <ul className={`${card} divide-y divide-border/60 px-4`}>
              {g.items.map((i) => (
                <li key={i.id} className="py-2.5">
                  <div className="flex items-center gap-3">
                    <p id={`pm-i-${i.id}`} className="min-w-0 flex-1 text-[15px] leading-snug">{i.label}</p>
                    <CompactSegment options={OPTIONS} labelledBy={`pm-i-${i.id}`} value={i.result === "pending" ? undefined : i.result} onChange={(result) => set(i.id, () => ({ result }))} />
                  </div>
                  {i.result === "fail" && (
                    <div className="mt-2 space-y-2">
                      <textarea aria-label={`ملاحظة: ${i.label}`} placeholder="صف الخلل (مطلوب)" rows={2} maxLength={500} className={`${fieldClassName} h-auto resize-y py-2 leading-relaxed`}
                        value={i.note} onChange={(e) => set(i.id, () => ({ note: e.target.value }))} />
                      <ItemPhotos visitId={v.id} item={i} onChange={(f) => set(i.id, (x) => ({ photos: f(x.photos) }))} onBusy={(d) => setUploads((n) => n + d)} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        <section aria-labelledby="pm-notes-h">
          <h2 id="pm-notes-h" className={sectionTitle}>ملاحظات الزيارة (تظهر في التقرير)</h2>
          <div className={`${card} p-4`}><textarea aria-labelledby="pm-notes-h" rows={3} maxLength={5000} className={`${fieldClassName} h-auto resize-y py-2.5 leading-relaxed`} value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        </section>
      </fieldset>

      <div className={bar}>
        <div className="mb-2 flex items-center gap-3">
          <div aria-hidden="true" className="h-1 flex-1 overflow-hidden rounded-full bg-black/10"><div className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${(done / Math.max(1, items.length)) * 100}%` }} /></div>
          <span aria-live="polite" className="shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">{done} من {items.length}{failed > 0 && <span className="text-red-700"> · {failed} بها خلل</span>}{dirty && <span className="text-amber-800"> · غير محفوظة</span>}</span>
        </div>
        {err && <p role="alert" className="mb-2 text-sm text-red-700">{err}</p>}
        <div className="flex gap-2">
          <Button type="button" size="lg" variant="secondary" disabled={busy || !dirty} className="rounded-xl px-5 text-base font-bold" onClick={() => void save()}>{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}حفظ</Button>
          <Button type="button" size="lg" disabled={busy || uploads > 0} className="flex-1 rounded-xl text-base font-bold" onClick={() => { setErr(problem); if (!problem) setSigning(true); }}>{uploads > 0 ? "جارٍ رفع الصور…" : "إنهاء وتوقيع العميل"}</Button>
        </div>
      </div>

      <Dialog open={signing} onOpenChange={(o) => { if (!busy) setSigning(o); }}>
        {signing && <SignOff failed={failed} total={items.length} busy={busy} setBusy={setBusy} send={async (sign, png) => {
          const fd = new FormData();
          fd.append("data", JSON.stringify({ ...body, version, ...sign }));
          if (png) fd.append("signature", new File([png], "signature.png", { type: "image/png" }));
          await pmFetch(`/api/pm/visits/${v.id}/complete`, "POST", fd);
          setFinished(true); setSigning(false); toast.success("اكتملت الزيارة"); router.refresh();
        }} />}
      </Dialog>
    </>
  );
}

function ItemPhotos({ visitId, item, onChange, onBusy }: { visitId: string; item: PmItem; onChange: (f: (p: PmPhoto[]) => PmPhoto[]) => void; onBusy: (d: 1 | -1) => void }) {
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  async function upload(files: FileList | null) {
    const list = Array.from(files ?? []), room = MAX_ITEM_PHOTOS - item.photos.length;
    if (!list.length) return;
    if (list.length > room) toast.warning(`الحد ${MAX_ITEM_PHOTOS} صور لكل بند، رُفع ما يتسع فقط`);
    setBusy(true); onBusy(1);
    for (const f of list.slice(0, room)) {
      try {
        const fd = new FormData();
        fd.append("itemId", item.id); fd.append("file", new File([await shrink(f)], "photo.jpg", { type: "image/jpeg" }));
        const { id } = await pmFetch<{ id: string }>(`/api/pm/visits/${visitId}/photos`, "POST", fd);
        onChange((p) => [...p, { id }]);
      } catch (e) { toast.error((e as Error).message); }
    }
    if (input.current) input.current.value = "";
    setBusy(false); onBusy(-1);
  }
  async function remove(id: string) {
    if (!window.confirm("حذف هذه الصورة؟")) return;
    try { await pmFetch(`/api/pm/attachments/${id}`, "DELETE"); onChange((p) => p.filter((x) => x.id !== id)); } catch (e) { toast.error((e as Error).message); }
  }
  return (
    <ul className="flex flex-wrap gap-2" aria-label={`صور: ${item.label}`}>
      {item.photos.map((p, n) => (
        <li key={p.id} className="relative size-20 overflow-hidden rounded-xl bg-secondary">
          <Photo id={p.id} alt={`صورة ${n + 1}: ${item.label}`} />
          <button type="button" onClick={() => void remove(p.id)} aria-label={`حذف الصورة ${n + 1}`} className="press-feedback absolute start-1 top-1 flex size-7 items-center justify-center rounded-full bg-black/55 text-white after:absolute after:-inset-2 after:content-['']"><X aria-hidden="true" className="size-4" /></button>
        </li>
      ))}
      {item.photos.length < MAX_ITEM_PHOTOS && (
        <li>
          <label className={`press-feedback flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-primary/30 bg-primary/5 text-xs font-semibold text-primary focus-within:ring-2 focus-within:ring-primary/40 ${busy ? "pointer-events-none opacity-60" : ""}`}>
            <input ref={input} type="file" accept="image/*" multiple className="sr-only" disabled={busy} aria-label={`إضافة صورة: ${item.label}`} onChange={(e) => void upload(e.target.files)} />
            {busy ? <Loader2 aria-hidden="true" className="size-5 animate-spin" /> : <Camera aria-hidden="true" className="size-5" />}{busy ? "يُرفع…" : item.photos.length ? "إضافة" : "صورة*"}
          </label>
        </li>
      )}
    </ul>
  );
}
const Photo = ({ id, alt }: { id: string; alt: string }) => (
  <a href={`/api/pm/attachments/${id}`} target="_blank" rel="noreferrer" className="block size-full"><img src={`/api/pm/attachments/${id}`} alt={alt} loading="lazy" className="size-full object-cover" /></a>
);

/* ---------- التوقيع ---------- */
function SignOff({ failed, total, busy, setBusy, send }: { failed: number; total: number; busy: boolean; setBusy: (b: boolean) => void; send: (s: { signoffName: string; absentReason: string }, png: Blob | null) => Promise<void> }) {
  const [absent, setAbsent] = useState(false);
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const [png, setPng] = useState<Blob | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!absent && !png) { setErr("توقيع العميل مطلوب"); return; }
    setBusy(true); setErr(null);
    try { await send(absent ? { signoffName: "", absentReason: reason } : { signoffName: name, absentReason: "" }, absent ? null : png); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <DialogContent dir="rtl" closeDisabled={busy} className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
      <DialogHeader>
        <DialogTitle>توقيع العميل</DialogTitle>
        <DialogDescription>{failed ? `${failed} من ${total} بنداً بها خلل.` : `كل البنود سليمة (${total}).`} لا تُعدَّل الزيارة بعد التوقيع.</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="contents">
        <DialogBody className="-mx-1 space-y-4 px-1">
          {absent ? (
            <div><label htmlFor="so-reason" className="mb-1.5 block text-sm font-semibold">سبب تعذّر التوقيع</label><textarea id="so-reason" required rows={2} maxLength={500} placeholder="مثال: لا يوجد مسؤول في الموقع" className={`${fieldClassName} h-auto resize-y py-2.5`} value={reason} onChange={(e) => setReason(e.target.value)} /></div>
          ) : (
            <>
              <div><label htmlFor="so-name" className="mb-1.5 block text-sm font-semibold">اسم الموقّع</label><input id="so-name" required maxLength={120} autoComplete="off" className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} /></div>
              <SignaturePad onChange={setPng} disabled={busy} />
            </>
          )}
          <label className="flex min-h-11 items-center gap-2.5 text-sm font-medium"><input type="checkbox" className="size-5 accent-[var(--primary)]" checked={absent} onChange={(e) => { setAbsent(e.target.checked); setPng(null); setErr(null); }} />تعذّر توقيع العميل</label>
          {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
        </DialogBody>
        <DialogFooter><Button type="submit" size="lg" disabled={busy} className="w-full rounded-xl px-6 text-base font-bold sm:w-auto">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}إنهاء الزيارة</Button></DialogFooter>
      </form>
    </DialogContent>
  );
}

/* ---------- النتيجة ---------- */
function Results({ v }: { v: PmVisitDetail }) {
  return (
    <>
      {groupItems(v.items).map((g, gi) => (
        <section key={g.label} aria-labelledby={`pr-g${gi}`}>
          <h2 id={`pr-g${gi}`} className={sectionTitle}>{g.label}</h2>
          <ul className={`${card} divide-y divide-border/60 px-4`}>
            {g.items.map((i) => (
              <li key={i.id} className="py-3">
                <p className="flex items-center justify-between gap-3 text-[15px]">{i.label}<span className={`shrink-0 text-sm font-semibold ${i.result === "fail" ? "text-red-700" : i.result === "pass" ? "text-green-700" : "text-muted-foreground"}`}>{RESULT_LABEL[i.result]}</span></p>
                {i.result === "fail" && (
                  <>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{i.note}</p>
                    {i.photos.length > 0 && <ul className="mt-2 flex flex-wrap gap-2">{i.photos.map((p, n) => <li key={p.id} className="size-20 overflow-hidden rounded-xl bg-secondary"><Photo id={p.id} alt={`صورة ${n + 1}: ${i.label}`} /></li>)}</ul>}
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {v.notes && <section aria-labelledby="pr-notes"><h2 id="pr-notes" className={sectionTitle}>ملاحظات الزيارة</h2><p className={`${card} whitespace-pre-wrap p-4 text-[15px]`}>{v.notes}</p></section>}
    </>
  );
}

function Completed({ v, perms }: { v: PmVisitDetail; perms: Perms }) {
  const router = useRouter();
  const [busy, setBusy] = useState<"quote" | "share" | null>(null);
  const done = v.completedAt ? nowRiyadh(new Date(v.completedAt)) : null;
  async function quote() {
    setBusy("quote");
    try { const q = await pmFetch<{ id: string }>(`/api/pm/visits/${v.id}/quote`, "POST"); router.push(perms.viewQuote ? `/documents/${q.id}` : "/pm"); }
    catch (e) { toast.error((e as Error).message); setBusy(null); }
  }
  async function share() {
    const w = window.open("", "_blank");   // قبل الانتظار كي لا يحجبها المتصفح
    setBusy("share");
    try { const r = await pmFetch<{ wa: string }>(`/api/pm/visits/${v.id}/share`, "POST"); if (w) w.location.href = r.wa; else window.location.href = r.wa; }
    catch (e) { w?.close(); toast.error((e as Error).message); } finally { setBusy(null); }
  }
  return (
    <>
      <div className="grid gap-2 sm:grid-cols-2">
        {v.quote ? (perms.viewQuote && <a href={`/documents/${v.quote.docId}`} className={`${link} sm:col-span-2`}><FilePlus2 aria-hidden="true" className="size-4" />عرض السعر: {v.quote.serial ?? "مسودة"}</a>)
          : perms.quote && v.failed > 0 && <Button type="button" size="lg" disabled={busy !== null} className="rounded-xl text-base font-bold sm:col-span-2" onClick={() => void quote()}>{busy === "quote" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <FilePlus2 data-icon="inline-start" />}إنشاء عرض سعر للبنود التي بها خلل ({v.failed})</Button>}
        <a href={`/api/pm/visits/${v.id}/pdf`} className={link}><FileDown aria-hidden="true" className="size-4" />تقرير PDF</a>
        {perms.manage && <button type="button" disabled={busy !== null} className={link} onClick={() => void share()}>{busy === "share" ? <Loader2 aria-hidden="true" className="size-4 animate-spin" /> : <MessageCircle aria-hidden="true" className="size-4" />}إرسال التقرير بواتساب</button>}
      </div>
      <Results v={v} />
      <section aria-labelledby="pr-sign">
        <h2 id="pr-sign" className={sectionTitle}>الاعتماد</h2>
        <div className={`${card} space-y-2 p-4 text-[15px]`}>
          {done && <p className="text-sm text-muted-foreground">اكتملت {slashDate(done.today)} <bdi dir="ltr" className="tabular-nums">{done.time}</bdi></p>}
          {v.signatureId ? <><p>وقّع: <b>{v.signoffName}</b></p><img src={`/api/pm/attachments/${v.signatureId}`} alt={`توقيع ${v.signoffName}`} className="h-28 rounded-xl ring-1 ring-black/5" /></> : <p>تعذّر توقيع العميل: {v.absentReason}</p>}
        </div>
      </section>
    </>
  );
}
