"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, CalendarCog, ChevronRight, CircleCheck, CircleX, Ellipsis, FileDown, FilePlus2, FileSignature, Loader2, LocateFixed, MapPin, MessageCircle, Phone, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { CompactSegment } from "./ui/compact-segment";
import { fieldClassName } from "./ui/field";
import { NumberStepper } from "./number-stepper";
import { OptionSelect } from "./option-select";
import { Photos } from "./inspection-ui";
import { STATUS_PILL, inspectionDate } from "./inspections-list";
import { CAPACITY_OPTIONS } from "@/lib/options-defaults";
import { GeoError, locateMapUrl } from "@/lib/geo";
import { telNumber, waNumber } from "@/lib/phone";
import {
  CHECK_LABEL, INSPECTION_LABEL, isExecutionComplete,
  type CheckItem, type CheckState, type InspectionData, type InspectionFull, type InspectionStatus,
} from "@/lib/inspection-types";

const txt = (n: number | undefined | null) => (n == null ? "" : String(n));
const httpUrl = (v: string) => /^https?:\/\//i.test(v);
type Checks = NonNullable<InspectionData["checks"]>;

const card = "rounded-3xl bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] ring-1 ring-black/5";
// أزرار بطاقة الزيارة بأسلوب بطاقة جهة الاتصال في iOS: أيقونة فوق تسمية قصيرة، فتتسع ثلاثة في صف واحد على الجوال
const tile = "press-feedback flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl bg-primary/8 px-1 text-xs font-semibold text-primary hover:bg-primary/12 disabled:opacity-50";
const TILE_COLS = ["", "grid-cols-1", "grid-cols-2", "grid-cols-3"];
const sectionTitle = "px-4 pb-1.5 text-[13px] font-semibold text-muted-foreground";

/** صف في قائمة مجمّعة: inline = العنوان يميناً والأداة يساراً في سطر واحد، وإلا فالعنوان فوق الحقل */
function Row({ label, htmlFor, inline = false, children }: { label: string; htmlFor: string; inline?: boolean; children: React.ReactNode }) {
  return inline ? (
    <div className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
      <label htmlFor={htmlFor} className="min-w-0 text-[15px]">{label}</label>
      <div className="w-40 shrink-0">{children}</div>
    </div>
  ) : (
    <div className="px-4 py-3">
      <label htmlFor={htmlFor} className="mb-1.5 block text-[15px]">{label}</label>
      {children}
    </div>
  );
}

/* ---------- حالات بند الفحص: سليم / ملاحظة / لا ينطبق ---------- */
const CHECK_OPTIONS: { value: CheckState; label: string; tone: string }[] = [
  { value: "ok", label: CHECK_LABEL.ok, tone: "text-green-700" },
  { value: "issue", label: CHECK_LABEL.issue, tone: "text-amber-700" },
  { value: "na", label: CHECK_LABEL.na, tone: "text-slate-700" },
];

/**
 * صفحة المعاينة (المرحلة الثانية، للجوال أولاً). تعرض فقط: بيانات الزيارة للقراءة (الاسم والموعد والمندوب والجوال ورابط الموقع)،
 * ومواصفات المصعد، وقائمة الفحص، والملاحظات والصور. لا حقول عميل ولا تسعير، والمندوب يُختار عند الجدولة فقط.
 * الحفظ من شريط زجاجي ملتصق بالأسفل، وإجراءات المكتب (عرض سعر، عقد، قبول/رفض، إعادة جدولة، حذف) في قائمة «المزيد».
 */
export function InspectionExecution({ inspection: i, checkItems, doorTypes, doorSizes, perms, companyName = "" }: {
  inspection: InspectionFull; checkItems: CheckItem[]; doorTypes: string[]; doorSizes: string[];
  /** توقيع رسالة واتساب للعميل (من «بيانات المنشأة»؛ بلا اسم تُرسل بلا توقيع) */
  companyName?: string;
  /** agents: يظهر اسم المندوب لمن يملك صلاحية المناديب فقط (كما في قائمة المعاينات) */
  perms: { edit: boolean; contract: boolean; quote: boolean; pdf: boolean; agents: boolean };
}) {
  const router = useRouter();
  const d = i.data;
  const [mapUrl, setMapUrl] = useState(i.mapUrl);
  const [locating, setLocating] = useState(false);
  const [buildingName, setBuildingName] = useState(d.buildingName ?? "");
  const [floors, setFloors] = useState(d.floors ?? "");
  const [elevators, setElevators] = useState(txt(d.elevatorsCount) || "1");
  const [stops, setStops] = useState(d.stops ?? "");
  const [capacity, setCapacity] = useState(d.capacity ?? "");
  const [doorType, setDoorType] = useState(d.doorType ?? "");
  const [doorSize, setDoorSize] = useState(d.doorSize ?? "");
  const [checks, setChecks] = useState<Checks>(() => structuredClone(d.checks ?? {}));
  const [notes, setNotes] = useState(d.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [focusNote, setFocusNote] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"reject" | "reschedule" | null>(null);
  const [reason, setReason] = useState("");
  const [newAt, setNewAt] = useState(i.scheduledAt);

  const body = useMemo(() => JSON.stringify({ mapUrl, buildingName, floors, elevators, stops, capacity, doorType, doorSize, checks, notes }),
    [mapUrl, buildingName, floors, elevators, stops, capacity, doorType, doorSize, checks, notes]);
  const [snap, setSnap] = useState(body);
  const dirty = snap !== body;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const setState = (it: CheckItem, s: CheckState) => {
    setChecks((c) => ({ ...c, [it.id]: { s, note: c[it.id]?.note ?? "", label: it.label } }));
    setFocusNote(s === "issue" && checks[it.id]?.s !== "issue" ? it.id : null);
  };
  const setNote = (it: CheckItem, note: string) => setChecks((c) => ({ ...c, [it.id]: { ...c[it.id], note } }));

  const done = checkItems.filter((it) => checks[it.id]).length;
  const issues = checkItems.filter((it) => checks[it.id]?.s === "issue").length;
  const scheduled = i.status === "scheduled";
  const ready = scheduled && isExecutionComplete(checkItems, checks);
  /** يأخذ موقع الجهاز (GPS) رابطاً جديداً للموقع، ويُثبَّت مع «حفظ التعديلات» */
  async function updateLocation() {
    setLocating(true);
    try {
      const { url, accuracy } = await locateMapUrl();
      setMapUrl(url);
      toast.success("تم تحديث الموقع", { description: `الدقة ≈ ${accuracy} م. اضغط «حفظ التعديلات» لتثبيته.` });
    } catch (e) {
      (e instanceof GeoError && e.denied ? toast.warning : toast.error)((e as Error).message);
    } finally {
      setLocating(false);
    }
  }

  const tel = telNumber(i.client.phone);
  const wa = waNumber(i.client.phone);
  // قبل الزيارة: تأكيد الموعد، وبعدها: إشعار بالمعاينة
  const when = i.scheduledAt ? inspectionDate(i.scheduledAt) : "";
  const sign = companyName.trim() ? `\n${companyName.trim()}` : "";
  const waText = scheduled
    ? `السلام عليكم ${i.client.name}،\nنؤكد لكم موعد معاينة الموقع${when ? ` بتاريخ ${when}` : ""}.${sign}`
    : `السلام عليكم ${i.client.name}،\nتمت معاينة موقعكم${buildingName ? ` (${buildingName})` : ""}، وسنوافيكم بعرض السعر قريباً.${sign}`;

  /** يحفظ ويعيد الحالة بعد الحفظ */
  async function save(): Promise<InspectionStatus> {
    const n = Number(elevators);
    const res = await fetch(`/api/inspections/${i.id}/execute`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mapUrl: mapUrl !== i.mapUrl ? mapUrl : undefined, buildingName, floors, elevatorsCount: elevators.trim() && n >= 1 ? Math.trunc(n) : undefined, stops, capacity, doorType, doorSize, checks, notes }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((Array.isArray(j.issues) ? j.issues[0]?.message : null) ?? j.error ?? "تعذّر الحفظ");
    setSnap(body);
    return j.status as InspectionStatus;
  }
  async function onSave() {
    setBusy(true); setErr(null);
    try {
      const status = await save();
      toast.success(scheduled && status === "done" ? "تم الحفظ واكتملت المعاينة" : "تم حفظ التعديلات");
      router.refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  /** إجراءات القائمة تعمل على آخر ما حُفظ، فتُحفظ التعديلات أولاً */
  async function saveThen(go: () => void) {
    if (!dirty) { go(); return; }
    setBusy(true); setErr(null);
    try { await save(); go(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  /** إجراءات المكتب على الحالة والموعد والحذف: لا تمس بيانات الفحص غير المحفوظة */
  async function patch(payload: object, message: string) {
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/inspections/${i.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((Array.isArray(j.issues) ? j.issues[0]?.message : null) ?? j.error ?? "تعذّر التنفيذ");
      toast.success(message); setDialog(null); router.refresh();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function remove() {
    if (!window.confirm(`حذف المعاينة ${i.serial} وصورها نهائياً؟${i.contract ? "\nالعقد الناتج عنها لا يتأثر." : ""}`)) return;
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/inspections/${i.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "تعذّر الحذف");
      setSnap(body); toast.success("حُذفت المعاينة"); router.push("/inspections");
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  const menu = perms.pdf || perms.edit || !!wa;
  const hasMap = httpUrl(mapUrl);
  const tiles = Number(tel.length >= 7) + Number(hasMap) + Number(perms.edit);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <header>
        {/* تنقل كامل عمداً (لا Link) ليعمل تنبيه «تعديلات غير محفوظة» عند المغادرة */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/inspections" className="press-feedback -ms-2 inline-flex min-h-11 items-center gap-0.5 rounded-full pe-3 ps-1 text-[17px] text-primary hover:bg-black/5">
          <ChevronRight aria-hidden="true" className="size-6" />المعاينات
        </a>
        <h1 className="type-large-title mt-1">التنفيذ الميداني</h1>
        <p className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
          <bdi dir="ltr" className="tabular-nums">{i.serial}</bdi>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_PILL[i.status]}`}>{INSPECTION_LABEL[i.status]}</span>
          {dirty && <span className="text-xs font-semibold text-amber-800">غير محفوظة</span>}
        </p>
      </header>

      {/* 1. بيانات الزيارة من الجدولة: قراءة فقط */}
      <section aria-labelledby="ex-visit">
        <h2 id="ex-visit" className={sectionTitle}>الزيارة</h2>
        <div className={`${card} p-4`}>
          <p className="truncate text-lg font-bold leading-snug">{i.client.name || "عميل غير مسمّى"}</p>
          {when && <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground"><CalendarClock aria-hidden="true" className="size-3.5" />{when}</p>}
          {perms.agents && i.agentName && <p className="mt-0.5 flex min-w-0 items-center gap-1 text-sm text-muted-foreground"><UserRound aria-hidden="true" className="size-3.5 shrink-0" /><span className="truncate">المندوب: {i.agentName}</span></p>}
          {tel.length >= 7 && <p className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground"><Phone aria-hidden="true" className="size-3.5" /><bdi dir="ltr" className="tabular-nums">{i.client.phone}</bdi></p>}
          {tiles > 0 && (
            <div className={`mt-3 grid gap-2 ${TILE_COLS[tiles]}`}>
              {tel.length >= 7 && <a href={`tel:${tel}`} className={tile} aria-label={`اتصال ${i.client.phone}`}><Phone aria-hidden="true" className="size-5" />اتصال</a>}
              {hasMap && <a href={mapUrl} target="_blank" rel="noreferrer" className={tile}><MapPin aria-hidden="true" className="size-5" />فتح في الخرائط</a>}
              {perms.edit && (
                <button type="button" className={tile} disabled={locating || busy} aria-busy={locating} onClick={() => void updateLocation()}>
                  {locating ? <Loader2 aria-hidden="true" className="size-5 animate-spin" /> : <LocateFixed aria-hidden="true" className="size-5" />}
                  {locating ? "جارٍ التحديد…" : "تحديث الموقع"}
                </button>
              )}
            </div>
          )}
          {mapUrl !== i.mapUrl && <p role="status" className="mt-2 text-xs font-medium text-amber-800">الموقع الجديد لم يُحفظ بعد</p>}
          {i.status === "rejected" && i.data.rejectReason && <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">سبب الرفض: {i.data.rejectReason}</p>}
          {(i.contract || i.quote) && (
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-border/60 pt-3 text-sm">
              {i.contract && <a className="font-medium text-primary hover:underline" href={`/documents/${i.contract.docId}`}>العقد: {i.contract.serial ?? "مسودة"}</a>}
              {i.quote && <a className="font-medium text-primary hover:underline" href={`/documents/${i.quote.docId}`}>عرض السعر: {i.quote.serial ?? "مسودة"}</a>}
            </p>
          )}
        </div>
      </section>

      <fieldset disabled={busy || !perms.edit} className="min-w-0 space-y-6 border-0 p-0">
        {/* 2. مواصفات المصعد: قائمة مجمّعة، العنوان يميناً والقيمة يساراً */}
        <section aria-labelledby="ex-specs">
          <h2 id="ex-specs" className={sectionTitle}>مواصفات المصعد</h2>
          <div className={`${card} divide-y divide-border/60`}>
            <Row label="اسم المبنى / المنشأة" htmlFor="ex-bname">
              <input id="ex-bname" autoComplete="off" maxLength={300} className={fieldClassName} value={buildingName} onChange={(e) => setBuildingName(e.target.value)} />
            </Row>
            <Row label="عدد الأدوار" htmlFor="ex-floors" inline><NumberStepper id="ex-floors" label="عدد الأدوار" min={1} value={floors} onChange={setFloors} /></Row>
            <Row label="عدد المصاعد" htmlFor="ex-elev" inline><NumberStepper id="ex-elev" label="عدد المصاعد" min={1} value={elevators} onChange={setElevators} /></Row>
            <Row label="عدد الوقفات" htmlFor="ex-stops" inline><NumberStepper id="ex-stops" label="عدد الوقفات" min={1} value={stops} onChange={setStops} /></Row>
            <Row label="الحمولة" htmlFor="ex-cap" inline><OptionSelect id="ex-cap" value={capacity} options={CAPACITY_OPTIONS} onChange={setCapacity} selectClassName={fieldClassName} /></Row>
            <Row label="نوع الباب" htmlFor="ex-door" inline><OptionSelect id="ex-door" value={doorType} options={doorTypes} onChange={setDoorType} selectClassName={fieldClassName} /></Row>
            <Row label="حجم الباب" htmlFor="ex-dsize" inline><OptionSelect id="ex-dsize" value={doorSize} options={doorSizes} onChange={setDoorSize} selectClassName={fieldClassName} /></Row>
          </div>
        </section>

        {/* 3. قائمة الفحص: العنوان يميناً والمفتاح يساراً، وخانة الملاحظة لا تظهر إلا مع «ملاحظة» */}
        <section aria-labelledby="ex-checks">
          <div className="flex items-baseline justify-between gap-2 px-4 pb-1.5">
            <h2 id="ex-checks" className="text-[13px] font-semibold text-muted-foreground">قائمة الفحص الميداني</h2>
            <p className="text-[13px] font-semibold tabular-nums text-muted-foreground" aria-live="polite">{done} من {checkItems.length}{issues > 0 && <span className="text-amber-700"> · {issues} ملاحظة</span>}</p>
          </div>
          <ul className={`${card} divide-y divide-border/60 px-4`}>
            {checkItems.map((it) => {
              const c = checks[it.id];
              return (
                <li key={it.id} className="py-2.5">
                  <div className="flex items-center gap-3">
                    <p id={`ex-lbl-${it.id}`} className="min-w-0 flex-1 text-[15px] leading-snug">{it.label}</p>
                    <CompactSegment options={CHECK_OPTIONS} labelledBy={`ex-lbl-${it.id}`} value={c?.s} onChange={(s) => setState(it, s)} />
                  </div>
                  {c?.s === "issue" && (
                    <textarea aria-label={`ملاحظة: ${it.label}`} placeholder="اكتب الملاحظة (مطلوبة لإنهاء المعاينة)" rows={2} maxLength={500} autoFocus={focusNote === it.id}
                      className={`${fieldClassName} mt-2 h-auto resize-y py-2 leading-relaxed`} value={c.note ?? ""} onChange={(e) => setNote(it, e.target.value)} />
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        {/* 4. الملاحظات والصور */}
        <section aria-labelledby="ex-media" className="space-y-3">
          <h2 id="ex-media" className={`${sectionTitle} pb-0`}>الملاحظات والصور</h2>
          <div className={`${card} p-4`}>
            <label htmlFor="ex-notes" className="mb-1.5 block text-[15px] font-semibold">ملاحظات المعاينة</label>
            <textarea id="ex-notes" rows={4} maxLength={5000} placeholder="أي تفاصيل أخرى من الموقع…"
              className={`${fieldClassName} h-auto resize-y py-2.5 leading-relaxed`} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </section>
      </fieldset>

      <Photos id={i.id} photos={i.photos} canEdit={perms.edit} />

      {/* شريط الحفظ: زجاجي ملتصق بأسفل الشاشة (فوق شريط التنقل على الجوال)، والإجراءات الأخرى في «المزيد» */}
      {(perms.edit || menu) && (
        <div className="sticky bottom-[var(--app-nav-clearance,0px)] z-10 -mx-4 border-t glass-surface px-4 pt-2.5 pb-3 md:mx-0 md:rounded-2xl md:border-0 md:shadow-sm md:ring-1 md:ring-black/5">
          <div className="mb-2 flex items-center gap-3">
            <div aria-hidden="true" className="h-1 flex-1 overflow-hidden rounded-full bg-black/10">
              <div className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${checkItems.length ? (done / checkItems.length) * 100 : 0}%` }} />
            </div>
            <span className="shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
              {ready ? "اكتمل الفحص: تصبح «مكتملة» عند الحفظ" : `تم فحص ${done} من ${checkItems.length}`}
            </span>
          </div>
          {err && <p role="alert" className="mb-2 text-sm text-red-700">{err}</p>}
          <div className="flex items-center justify-end gap-2">
            {perms.edit && (
              <Button type="button" size="lg" disabled={busy} className="flex-1 rounded-xl text-base font-bold" onClick={() => void onSave()}>
                {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الحفظ…" : "حفظ التعديلات"}
              </Button>
            )}
            {menu && (
              // modal={false}: النوافذ تُفتح بعد إغلاق القائمة دون أن يبقى التركيز معلّقاً
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="إجراءات أخرى" disabled={busy}
                    className="press-feedback flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-foreground hover:bg-secondary/80 disabled:opacity-50 data-[state=open]:bg-secondary/80">
                    <Ellipsis className="size-5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" side="top">
                  {perms.pdf && <DropdownMenuItem onSelect={() => void saveThen(() => { const a = document.createElement("a"); a.href = `/api/inspections/${i.id}/pdf`; a.click(); })}><FileDown />تقرير PDF</DropdownMenuItem>}
                  {wa && <DropdownMenuItem asChild><a href={`https://wa.me/${wa}?text=${encodeURIComponent(waText)}`} target="_blank" rel="noreferrer"><MessageCircle />واتساب العميل</a></DropdownMenuItem>}
                  {perms.quote && <DropdownMenuItem onSelect={() => void saveThen(() => router.push(`/documents/new?type=quote&inspection=${i.id}`))}><FilePlus2 />{i.quote ? "عرض سعر آخر" : "إنشاء عرض سعر"}</DropdownMenuItem>}
                  {perms.contract && <DropdownMenuItem onSelect={() => void saveThen(() => router.push(`/documents/new?type=contract&inspection=${i.id}`))}><FileSignature />{i.contract ? "عقد آخر من المعاينة" : "تحويل إلى عقد"}</DropdownMenuItem>}
                  {perms.edit && (
                    <>
                      <DropdownMenuSeparator />
                      {i.status !== "accepted" && <DropdownMenuItem onSelect={() => void patch({ status: "accepted" }, "عُلّمت المعاينة مقبولة")}><CircleCheck />تعليم كمقبولة</DropdownMenuItem>}
                      {i.status !== "rejected" && <DropdownMenuItem onSelect={() => { setReason(""); setDialog("reject"); }}><CircleX />تعليم كمرفوضة…</DropdownMenuItem>}
                      <DropdownMenuItem onSelect={() => { setNewAt(i.scheduledAt); setDialog("reschedule"); }}><CalendarCog />إعادة الجدولة…</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => void remove()}><Trash2 />حذف المعاينة</DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      )}

      {/* الرفض يحتاج سبباً، وإعادة الجدولة موعداً جديداً: نافذة صغيرة لكل منهما */}
      <Dialog open={dialog !== null} onOpenChange={(o) => { if (!o && !busy) setDialog(null); }}>
        <DialogContent dir="rtl" className="gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={busy}>
          <DialogHeader className="px-6 pt-6 pb-4">
            <DialogTitle className="text-xl font-bold">{dialog === "reject" ? "رفض المعاينة" : "إعادة جدولة المعاينة"}</DialogTitle>
            <DialogDescription>{dialog === "reject" ? "يظهر السبب في المعاينة وفي مؤشرات أسباب الرفض." : "الموعد الجديد بتوقيت الرياض."}</DialogDescription>
          </DialogHeader>
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => {
            e.preventDefault();
            if (dialog === "reject") void patch({ status: "rejected", reason: reason.trim() }, "عُلّمت المعاينة مرفوضة");
            else void patch({ scheduledAt: newAt }, "تم تغيير الموعد");
          }}>
            <DialogBody className="px-6 pb-2">
              {dialog === "reject" ? (
                <>
                  <label htmlFor="ex-reason" className="mb-1.5 block text-sm font-medium">سبب الرفض</label>
                  <input id="ex-reason" autoFocus maxLength={500} placeholder="مثال: السعر مرتفع / اختار شركة أخرى" className={fieldClassName} value={reason} onChange={(e) => setReason(e.target.value)} />
                </>
              ) : (
                <>
                  <label htmlFor="ex-at" className="mb-1.5 block text-sm font-medium">الموعد الجديد</label>
                  <input id="ex-at" type="datetime-local" className={`${fieldClassName} tabular-nums`} value={newAt} onChange={(e) => setNewAt(e.target.value)} />
                </>
              )}
              {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
            </DialogBody>
            <div className="px-6 pt-4 pb-6">
              <Button type="submit" size="lg" disabled={busy || (dialog === "reject" ? !reason.trim() : !newAt)}
                className={`w-full rounded-xl text-base font-bold ${dialog === "reject" ? "bg-red-600 hover:bg-red-700" : ""}`}>
                {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{dialog === "reject" ? "رفض المعاينة" : "حفظ الموعد"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
