"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, BadgePercent, Building2, ClipboardCheck, FileText, Layers, ListOrdered, MapPin, Package, Paperclip, Plus, ShieldCheck, StickyNote, Trash2, Ungroup, UserRound, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { documentInputSchema, type DocumentInput } from "@/lib/schemas";
import { computeTotals, contractTotals, lineAmounts, lineProfit, money, profitTotals } from "@/lib/totals";
import { DEFAULT_ATTACHMENTS, stripInternal, TECH_CHECKS } from "@/lib/attachments";
import { CONTRACT_STATES, QUOTE_LABEL, QUOTE_STATUSES, STATE_LABEL, billableOf } from "@/lib/tracking-labels";
import { tafqeetSar } from "@/lib/tafqeet";
import { VARIABLES } from "@/lib/contract-vars";
import { CONTRACT_DEFAULTS, MAINTENANCE_CONTRACT_CLAUSES, QUOTE_DEFAULTS } from "@/lib/templates";
import { contractEnd, groupsToText, specsToText, textToGroups, textToSpecs } from "@/lib/clause-text";
import { agreementDayLabel, todayRiyadh as today } from "@/lib/dates";
import { CAPACITY_OPTIONS, DEFAULT_OPTIONS, type FieldOptions, type OptionKind } from "@/lib/options-defaults";
import type { DocumentData, Settings } from "@/lib/types";
import { DraftPreviewModal } from "./draft-preview-modal";
import { InstallmentsFields } from "./installments-fields";
import { CommissionFields, commissionBasis, commissionValue, type CommissionValue } from "./commission-ui";
import { RichNotesEditor } from "./rich-notes-editor";
import { CatalogPicker } from "./catalog-picker";
import { InstallationPicker } from "./installation-picker";
import { withSections } from "@/lib/quote-sections";
import type { Installation } from "@/lib/installation-types";
import { NumberStepper } from "./number-stepper";
import { OptionSelect } from "./option-select";
import { Suggest } from "./suggest";
import { CreatableField } from "./creatable-field";
import { DEFAULT_UNITS, type Unit } from "@/lib/units-defaults";
import type { CatalogItem } from "@/lib/catalog";
import { phoneKey } from "@/lib/phone";
import type { InspectionPrefill } from "@/lib/inspection-types";
import type { BuildingChoice } from "@/lib/assets";

export type AgentLite = { id: string; name: string; defaultPercent: number | null; active: boolean };
export type ClientLite = { id: string; name: string; vatNumber?: string; address?: string; contactPerson?: string; phone?: string; email?: string };

const blankClient = { name: "", vatNumber: "", address: "", contactPerson: "", phone: "", email: "" };
// أقسام النموذج (Apple HIG): بطاقات بيضاء بزوايا 3xl وحد خفيف وظل ناعم على خلفية فاتحة؛ الأزرار بمتغيرات النظام (default / secondary)
const CARD = "gap-5 rounded-3xl border border-gray-100 bg-white shadow-sm ring-0 [--card-spacing:--spacing(6)]";
// القوائم الأصلية: الحدود والخلفية والارتفاع من .form-fields
const SELECT = "w-full px-3.5 text-base md:text-sm";
// تسمية الحقل: text-sm font-semibold بلون النص في النظام
const LABEL = "mb-2 justify-start text-start text-sm font-semibold text-foreground";
// أزرار الطرف الثاني (شركة / إضافة مالك / الترخيص السياحي): هيئة واحدة، وحالة «مفعّل» بلون النظام
const PARTY_BTN = (on: boolean) =>
  `inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 ${
    on ? "border-primary/30 bg-primary/10 text-primary" : "border-border bg-white text-foreground hover:bg-muted"}`;
const LABEL_MEDIUM = "mb-2 justify-start text-start text-sm font-medium text-foreground";
const InternalBadge = ({ children }: { children: React.ReactNode }) => (
  <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs leading-none font-medium text-slate-500">{children}</span>
);
/** عنوان القسم: أيقونة ثم العنوان بلون النص في النظام، وشارة «داخلي» لما لا يُطبع */
function SectionTitle({ icon: Icon, children, internal }: { icon: LucideIcon; children: React.ReactNode; internal?: string }) {
  return (
    <CardTitle className="flex flex-wrap items-center gap-2.5 text-lg font-bold text-foreground">
      <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
      {children}
      {internal && <InternalBadge>{internal}</InternalBadge>}
    </CardTitle>
  );
}
// عمود القيم في ملخص العرض: عرض ثابت ومحاذاة يمنى داخل LTR فتصطف الفواصل العشرية بين الصفوف
const NUM = "w-32 shrink-0 whitespace-nowrap text-right font-semibold tabular-nums";
const numOrUndef = (v: unknown) => (v === "" || v == null || Number.isNaN(Number(v)) ? undefined : Number(v));

/** القيم الافتراضية لكل نوع: العقد يبدأ بنص عقد الصيانة كاملاً، وعرض السعر بجدول فارغ وملاحظة جاهزة. */
export type Prefill = { client?: ClientLite; projectLocation?: string; contractRootId: string; contractLabel: string; visitId?: string; ticketId?: string; ticketNumber?: number };

function defaultsFor(type: "contract" | "quote", s: Settings, prefill?: Prefill, ins?: InspectionPrefill): DocumentInput {
  const q = type === "quote" ? prefill : undefined;      // عرض سعر لعقد موجود: عميله وموقعه جاهزان
  // من معاينة موقع: العميل والموقع (ولا يطغى على عميل العقد المرتبط)
  const base = {
    issueDate: today(), validUntil: "", vatRate: s.vatRate,
    client: q?.client ? { ...q.client } : ins ? { ...ins.client } : { ...blankClient },
    projectLocation: q?.projectLocation ?? ins?.projectLocation ?? "",
    ...(ins ? { fromInspection: ins.id } : {}),
    ...(q?.visitId ? { fromVisit: q.visitId } : {}),
    ...(q?.ticketId ? { fromTicket: q.ticketId } : {}),
  };
  if (type === "contract") {
    const d = ins?.data;
    const out: DocumentInput = {
      ...base, docType: "contract", title: CONTRACT_DEFAULTS.title,
      meta: { subtitle: CONTRACT_DEFAULTS.subtitle, agreementDay: agreementDayLabel(today()), elevatorsCount: 1, elevatorType: "", stops: "", doorType: "", doorSize: "", capacity: "",
        startDate: today(), endDate: contractEnd(today()), pricePerElevator: undefined, notes: "", partyIsCompany: false, crNumber: "", hasOwner: false, ownerName: "",
        attachments: structuredClone(DEFAULT_ATTACHMENTS) },
      commission: { agentId: "", percent: undefined },
      tracking: { state: "pending", paymentNote: "", periodicVisits: true },
      items: [], clauses: structuredClone(MAINTENANCE_CONTRACT_CLAUSES),
    };
    if (d) {
      const m = out.meta, keep = <T,>(v: T | undefined | "") => (v === undefined || v === "" ? undefined : v);
      Object.assign(m, Object.fromEntries(Object.entries({
        elevatorsCount: keep(d.elevatorsCount), elevatorType: keep(d.elevatorType), stops: keep(d.stops), doorType: keep(d.doorType), doorSize: keep(d.doorSize),
        capacity: keep(d.capacity), pricePerElevator: keep(d.pricePerElevator),
        startDate: keep(d.startDate), endDate: keep(d.endDate),
      }).filter(([, v]) => v !== undefined)));
      // بداية فقط => النهاية سنة بعدها (كما في الإنشاء العادي)
      if (d.startDate && !d.endDate) m.endDate = contractEnd(d.startDate);
      if (d.startDate) m.agreementDay = agreementDayLabel(d.startDate);
      if (d.partyIsCompany) { m.partyIsCompany = true; m.crNumber = d.crNumber ?? ""; }
      if (d.hasOwner && d.ownerName) { m.hasOwner = true; m.ownerName = d.ownerName; }
      m.attachments = { ...m.attachments, ...Object.fromEntries(Object.entries({ hajjPermit: keep(d.hajjPermit), activity: keep(d.activity), buildingName: keep(d.buildingName) }).filter(([, v]) => v !== undefined)) };
      if (ins?.agentId) out.commission = { agentId: ins.agentId, percent: ins.percent ?? undefined };
    }
    return out;
  }
  const first = ins?.data.elevatorsCount ? { description: "صيانة مصاعد", unit: QUOTE_DEFAULTS.unit, quantity: ins.data.elevatorsCount, unitPrice: ins.data.pricePerElevator ?? 0 } : null;
  return {
    ...base, docType: "quote", title: QUOTE_DEFAULTS.title, meta: { notes: QUOTE_DEFAULTS.notes },
    quoteTracking: { status: "prepared", note: "", contractRootId: q?.contractRootId ?? "" },
    items: [first ?? { description: "", unit: QUOTE_DEFAULTS.unit, quantity: 1, unitPrice: 0 }], clauses: [],
  };
}

/**
 * عنوان مرحلة بين أصناف العرض (من «إدراج تركيبة جاهزة»): صف بعرض القائمة بلا كمية ولا سعر، فيه عدد أصناف المرحلة وإجماليها.
 * الاسم يُعدَّل في مكانه ويُطبَّق على أصناف المرحلة عند مغادرة الحقل أو Enter (ولا يُقبل فارغاً، فلا يختفي العنوان أثناء الكتابة).
 * «بنود أخرى» (أصناف بلا مرحلة بعد مرحلة) عنوان ثابت بلا إجراءات.
 */
function StageHeaderRow({ title, other, count, total, onRename, onUngroup, onRemove }: {
  title: string; other: boolean; count: number; total: number;
  onRename: (name: string) => void; onUngroup: () => void; onRemove: () => void;
}) {
  const [draft, setDraft] = useState(title);
  const commit = () => { const v = draft.trim(); if (v && v !== title) onRename(v); else setDraft(title); };
  return (
    <div role="group" aria-label={`المرحلة: ${title}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-y border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900">
      <Layers aria-hidden="true" className="size-4 shrink-0 text-slate-500" />
      {other ? <span className="min-w-0 flex-1 text-slate-600">{title}</span> : (
        <input aria-label="اسم المرحلة" value={draft} maxLength={120} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } if (e.key === "Escape") { setDraft(title); } }}
          className="min-h-9 min-w-0 flex-1 basis-40 rounded-lg bg-transparent px-1.5 font-bold text-slate-900 outline-none transition-colors hover:bg-white/70 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-slate-900/15" />
      )}
      <span className="text-xs font-medium text-slate-500"><span className="tabular-nums">{count}</span> {count === 1 ? "صنف" : count === 2 ? "صنفان" : count <= 10 ? "أصناف" : "صنفاً"} · <bdi dir="ltr" className="tabular-nums">{money(total)}</bdi> ⃁</span>
      {!other && (
        <span className="flex items-center">
          <Button type="button" size="icon" variant="ghost" className="size-9 rounded-full text-slate-500 hover:text-slate-900" aria-label={`إلغاء مرحلة «${title}» (تبقى أصنافها)`} title="إلغاء المرحلة مع إبقاء أصنافها" onClick={onUngroup}><Ungroup className="size-4" /></Button>
          <Button type="button" size="icon" variant="ghost" className="size-9 rounded-full text-slate-500 hover:bg-red-50 hover:text-red-600" aria-label={`حذف مرحلة «${title}» وأصنافها`} title="حذف المرحلة وأصنافها" onClick={onRemove}><Trash2 className="size-4" /></Button>
        </span>
      )}
    </div>
  );
}

/** محرر نصي للقوائم (مواصفات / قوائم فحص): يحتفظ بنصه محلياً ويرسل الناتج المحلَّل للنموذج */
function LinesEditor({ initial, rows, onParse, label, hint }: {
  initial: string; rows: number; onParse: (text: string) => void; label: string; hint: string;
}) {
  const [text, setText] = useState(initial);
  return (
    <div>
      <Label>{label}</Label>
      <Textarea rows={rows} value={text} onChange={(e) => { setText(e.target.value); onParse(e.target.value); }} />
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

export function ContractBuilder({ settings, clients, agents, catalog = [], library = { view: false, add: false }, options, units, prefill, fromInspection, initial, revision = 1, defaultType = "contract", canApprove = true }: {
  settings: Settings; clients: ClientLite[]; agents: AgentLite[]; catalog?: CatalogItem[];
  /** صلاحيات المكتبة: view منتقي البنود، وadd «حفظ هذا البند في المكتبة» */
  library?: { view: boolean; add: boolean };
  options?: FieldOptions; units?: Unit[]; prefill?: Prefill; fromInspection?: InspectionPrefill; initial?: DocumentInput; revision?: number; defaultType?: "contract" | "quote";
  /** صلاحية الاعتماد لنوع الوثيقة؛ بدونها: معاينة وحفظ مسودة فقط */
  canApprove?: boolean;
}) {
  const router = useRouter();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agentList, setAgentList] = useState<AgentLite[]>(agents);
  const [opts, setOpts] = useState<FieldOptions>(options ?? DEFAULT_OPTIONS);
  const [unitList, setUnitList] = useState<string[]>(() => (units?.length ? units.map((u) => u.name) : DEFAULT_UNITS));
  const [quick, setQuick] = useState({ name: "", phone: "", busy: false, err: null as string | null });
  // رقم الترخيص السياحي: يظهر حقله بالزر بجوار «شركة»، أو تلقائياً إن كان محفوظاً
  const [showLicense, setShowLicense] = useState(() => !!(initial?.meta?.tourismLicense ?? "").trim());

  const form = useForm<DocumentInput>({ resolver: zodResolver(documentInputSchema), defaultValues: initial ?? defaultsFor(defaultType, settings, prefill, fromInspection) });
  const { register, control, watch, setValue, getValues, formState: { errors, isDirty } } = form;
  const items = useFieldArray({ control, name: "items" });
  const clauses = useFieldArray({ control, name: "clauses" });

  // تحذير المتصفح قبل إغلاق الصفحة أو مغادرتها وفيها تعديلات لم تُحفظ
  useEffect(() => {
    if (!isDirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isDirty]);

  const values = watch();
  const docType = values.docType;
  const isContract = docType === "contract";
  const qTotals = computeTotals(values.items ?? [], Number(values.vatRate) || 0, values.meta?.discount);
  const pTotals = profitTotals((values.items ?? []).map((i) => ({ quantity: Number(i?.quantity) || 0, unitPrice: Number(i?.unitPrice) || 0, unitCost: i?.unitCost })), values.meta?.discount);
  // نسبة الخصم من الإجمالي: مؤشر داخلي في المحرر فقط، لا يُخزَّن ولا يُطبع للعميل (المخزَّن مبلغ الخصم وحده)
  const discountPct = qTotals.gross > 0 && qTotals.discount > 0 ? Number(((qTotals.discount / qTotals.gross) * 100).toFixed(1)) : null;
  const hasCost = (values.items ?? []).some((i) => i?.unitCost != null && !Number.isNaN(i.unitCost));
  const cTotals = contractTotals(values.meta ?? {});
  // قيمة المصعد شاملة الضريبة: عرض داخلي في المحرر فقط (العقد يُطبع غير شامل الضريبة)
  const vatRate = Number(values.vatRate) || 0;
  const withVat = (n: number) => Math.round(n * (1 + vatRate / 100) * 100) / 100;
  // المعاينة بشكل المطبوع: بلا الاسم الداخلي
  const previewData: DocumentData = stripInternal({ ...values, status: "draft", serialNumber: null, revision, settings });
  // جوال الطرف الثاني لعميل مسجل (ولم يُختر عميل): الحفظ يربط الوثيقة به بدل إنشاء مكرر (lib/documents.ts)، فيُعرض ذلك هنا مع ربطه الآن
  const typedPhone = values.client?.id ? "" : phoneKey(values.client?.phone);
  const phoneMatch = typedPhone ? clients.find((x) => phoneKey(x.phone) === typedPhone) : undefined;


  /** وحدة جديدة من قائمة الوحدات: تُحفظ على السيرفر فتظهر في كل القوائم */
  async function addUnit(name: string): Promise<string> {
    const res = await fetch("/api/units", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? "تعذّرت الإضافة");
    setUnitList((l) => (l.includes(json.name) ? l : [...l, json.name]));
    return json.name as string;
  }

  /** اختيار بند من المكتبة داخل السطر نفسه: الوصف والوحدة والسعر وسعر الشراء (الكمية كما هي) */
  function fillLine(i: number, it: CatalogItem) {
    const o = { shouldDirty: true, shouldValidate: true } as const;
    setValue(`items.${i}.description`, it.description, o);
    setValue(`items.${i}.unit`, it.unit, o);
    setValue(`items.${i}.unitPrice`, it.unitPrice, o);
    setValue(`items.${i}.unitCost`, it.unitCost ?? undefined, o);
    if (!unitList.includes(it.unit)) setUnitList((l) => [...l, it.unit]);
  }

  // اسم العميل المحفوظ المرتبط: إن تغيّر الاسم المكتوب عنه صار «عميلاً جديداً» فلا يُكتب فوق سجل عميل آخر عند الحفظ
  const [linkedName, setLinkedName] = useState(() => (getValues("client.id") ? getValues("client.name") : ""));
  function pickClient(c: ClientLite) {
    if (c.id !== getValues("client.id")) pickSite("");
    setValue("client", { id: c.id, name: c.name, vatNumber: c.vatNumber ?? "", address: c.address ?? "", contactPerson: c.contactPerson ?? "", phone: c.phone ?? "", email: c.email ?? "" }, { shouldDirty: true, shouldValidate: true });
    setLinkedName(c.name);
  }
  // تعديل الاسم والعميل مرتبط = تعديل اسم العميل نفسه (يُحفظ في سجله ويظهر فوراً في الطباعة).
  // كان يفصل الربط فيُطابَق العميل القديم بجواله ويُحفظ باسمه القديم، فلا يتغير الاسم في العقد المطبوع.
  // لربط الوثيقة بعميل آخر: يُختار من الاقتراحات، أو «عميل جديد بدلاً منه» تحت الحقل.
  function unlinkClient() {
    pickSite("");
    setValue("client.id", undefined, { shouldDirty: true });
    setValue("client.phone", "", { shouldDirty: true });
    setLinkedName("");
  }

  /* ---- مبنى العرض: مباني العميل المحفوظ («شقق فواز الذهبي 1 - العزيزية» + عقده الفعّال) ---- */
  const clientId = values.client?.id;
  const [siteList, setSiteList] = useState<{ clientId: string; list: BuildingChoice[] } | null>(null);
  const sites = !isContract && clientId && siteList?.clientId === clientId ? siteList.list : null;
  const [linkLabel, setLinkLabel] = useState(prefill?.contractLabel ?? "");
  useEffect(() => {
    if (isContract || !clientId) return;
    let on = true;
    fetch(`/api/clients/${clientId}/buildings`).then((res) => (res.ok ? res.json() : { buildings: [] })).catch(() => ({ buildings: [] }))
      .then((j: { buildings?: BuildingChoice[] }) => {
        if (!on) return;
        const list = j.buildings ?? [];
        setSiteList({ clientId, list });
        // عرض جديد من صفحة العقد: مبنى ذلك العقد يُختار تلقائياً (إن كان مبنى واحداً)
        const linked = getValues("quoteTracking.contractRootId");
        const match = linked && !getValues("meta.buildingId") ? list.filter((b) => b.contract?.rootId === linked) : [];
        if (match.length === 1) {
          setValue("meta.buildingId", match[0].id); setValue("meta.site", match[0].title); setValue("meta.siteContract", match[0].contract?.serial ?? "");
        }
      });
    return () => { on = false; };
  }, [isContract, clientId, getValues, setValue]);
  /** اختيار المبنى يربط العرض بعقده الفعّال (ويُطبع رقمه)؛ «بدون تحديد» يفك ربطاً جاء من المبنى السابق */
  function pickSite(id: string) {
    const o = { shouldDirty: true } as const;
    const prev = sites?.find((x) => x.id === getValues("meta.buildingId"));
    const b = sites?.find((x) => x.id === id);
    setValue("meta.buildingId", b?.id ?? "", o); setValue("meta.site", b?.title ?? "", o); setValue("meta.siteContract", b?.contract?.serial ?? "", o);
    if (getValues("fromVisit")) return;   // عرض الزيارة مقيّد بعقدها
    const cur = getValues("quoteTracking.contractRootId") ?? "";
    if (b?.contract) { setValue("quoteTracking.contractRootId", b.contract.rootId, o); setLinkLabel(b.contract.serial ?? "عقد (مسودة)"); }
    else if (cur && prev?.contract?.rootId === cur) setValue("quoteTracking.contractRootId", "", o);
  }

  /**
   * «إدراج تركيبة جاهزة»: كل بند في التركيبة صنفٌ في العرض (الاسم والوحدة والكمية وسعر البيع، والتكلفة لمن يراها)،
   * واسم مرحلته على الصنف فيُرسم تحت عنوانها. السطر الفارغ الوحيد (بداية العرض) يحلّ محله المُدرج.
   */
  function insertInstallation(inst: Installation) {
    const rows = inst.stages.flatMap((st) => st.items.map((it) => ({
      description: it.name, unit: it.unit, quantity: it.quantity, unitPrice: it.unitPrice, section: st.name,
      ...(it.unitCost == null ? {} : { unitCost: it.unitCost }),
    })));
    if (!rows.length) return;
    const cur = getValues("items") ?? [];
    if (cur.length === 1 && !cur[0].description?.trim() && !Number(cur[0].unitPrice)) items.replace(rows); else items.append(rows);
    const fresh = [...new Set(rows.map((r) => r.unit))].filter((u) => !unitList.includes(u));
    if (fresh.length) setUnitList((l) => [...l, ...fresh]);
  }
  /** أصناف المرحلة [start..end]: إعادة تسميتها، أو إلغاؤها (تبقى الأصناف بلا مرحلة)، أو حذفها بأصنافها */
  const stageRange = (start: number, end: number) => Array.from({ length: end - start + 1 }, (_, k) => start + k);
  function setStage(start: number, end: number, name: string | undefined) {
    for (const k of stageRange(start, end)) setValue(`items.${k}.section`, name, { shouldDirty: true });
  }
  function removeStage(start: number, end: number, title: string) {
    if (!confirm(`حذف مرحلة «${title}» وأصنافها (${end - start + 1}) من العرض؟`)) return;
    if (end - start + 1 === (getValues("items") ?? []).length) items.replace([{ description: "", unit: QUOTE_DEFAULTS.unit, quantity: 1, unitPrice: 0 }]);
    else items.remove(stageRange(start, end));
  }

  /** حفظ بند العرض الحالي في المكتبة (وصف + وحدة + سعر) ليُستعمل في عروض لاحقة */
  const [libMsg, setLibMsg] = useState<{ i: number; text: string; bad?: boolean } | null>(null);
  async function saveToLibrary(i: number) {
    const it = getValues(`items.${i}`);
    try {
      const res = await fetch("/api/catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description: it.description, unit: it.unit, unitPrice: Number(it.unitPrice), unitCost: it.unitCost == null || Number.isNaN(it.unitCost) ? null : Number(it.unitCost) }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر الحفظ");
      setLibMsg({ i, text: "حُفظ في المكتبة." });
    } catch (e) { setLibMsg({ i, text: (e as Error).message, bad: true }); }
  }

  /** إضافة خيار مشترك (نوع/حجم باب) على السيرفر ثم إظهاره في القائمة فوراً */
  async function addOption(kind: OptionKind, value: string): Promise<string> {
    const res = await fetch("/api/options", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, value }) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? "تعذّرت الإضافة");
    setOpts((o) => (o[kind].includes(json.value) ? o : { ...o, [kind]: [...o[kind], json.value] }));
    return json.value as string;
  }

  // العمولة: النسبة والمبلغ مترابطان؛ يُحفظ أساس واحد (الحقل المكتوب آخراً) ويُمسح الآخر من النموذج
  const [cValue, setCValue] = useState<CommissionValue>(() => commissionValue(getValues("commission.percent"), getValues("commission.fixedAmount")));
  function changeCommission(v: CommissionValue) {
    setCValue(v);
    const b = commissionBasis(v);
    setValue("commission.percent", b.percent, { shouldDirty: true });
    setValue("commission.fixedAmount", b.fixedAmount, { shouldDirty: true });
  }
  /** اختيار مندوب: النسبة الافتراضية له تُملأ تلقائياً إن كان الحقل فارغاً */
  function pickAgent(id: string) {
    setValue("commission.agentId", id, { shouldDirty: true });
    const a = agentList.find((x) => x.id === id);
    if (!id) changeCommission({ basis: "percentage", text: "" });
    else if (a?.defaultPercent != null && cValue.text === "") changeCommission({ basis: "percentage", text: String(a.defaultPercent) });
  }
  async function quickAddAgent() {
    setQuick((q) => ({ ...q, busy: true, err: null }));
    try {
      const res = await fetch("/api/agents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: quick.name, phone: quick.phone }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "تعذّرت الإضافة");
      setAgentList((l) => [...l, { id: json.id, name: json.name, defaultPercent: json.defaultPercent, active: true }]);
      pickAgent(json.id);
      setQuick({ name: "", phone: "", busy: false, err: null });
    } catch (e) { setQuick((q) => ({ ...q, busy: false, err: (e as Error).message })); }
  }

  /** يحفظ المسودة ويعيد id (نخزّنه في النموذج حتى لا تتكرر الوثيقة عند إعادة المحاولة) */
  async function persist(): Promise<string> {
    const res = await fetch("/api/documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(getValues()) });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? "تعذّر الحفظ");
    setValue("id", json.id);
    form.reset(getValues());   // ما حُفظ لم يعد «تعديلاً غير محفوظ»: لا تحذير عند الانتقال بعده
    return json.id;
  }
  /** حذف المسودة (غير المعتمدة فقط). مسودة المراجعة تُحذف وحدها وتبقى النسخة المعتمدة */
  async function deleteThisDraft() {
    const id = getValues("id");
    if (!id) return;
    const isRev = revision > 1;
    if (!window.confirm(isRev ? "حذف مسودة هذه المراجعة؟ تبقى النسخة المعتمدة كما هي." : "حذف هذه المسودة نهائياً؟ لا يمكن التراجع.")) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر الحذف");
      form.reset(getValues());   // لا تحذير مغادرة بعد الحذف
      router.push(json.parentId ? `/documents/${json.parentId}` : json.docType === "quote" ? "/quotes" : "/contracts");
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  async function saveDraftOnly() {
    setBusy(true); setError(null);
    try { router.push(`/documents/${await persist()}/edit`); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function confirmAndLock() {
    setBusy(true); setError(null);
    try {
      const id = await persist();
      const res = await fetch(`/api/documents/${id}/confirm`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "تعذّر الاعتماد");
      router.push(`/documents/${id}`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  const err = (m?: string) => m && <p className="mt-1 text-xs text-red-600">{m}</p>;
  const arrErr = (e: unknown) => (e as { root?: { message?: string }; message?: string } | undefined)?.root?.message ?? (e as { message?: string } | undefined)?.message;
  const field = (label: string, id: string, node: React.ReactNode, e?: string, cls = "", labelCls = LABEL) => (
    <div className={cls}><Label htmlFor={id} className={labelCls}>{label}</Label>{node}{err(e)}</div>
  );
  // بطاقة المصاعد: تسميات text-sm font-medium
  const fieldM = (label: string, id: string, node: React.ReactNode, e?: string, cls = "") => field(label, id, node, e, cls, LABEL_MEDIUM);

  return (
    <div className="form-fields builder-theme mx-auto max-w-4xl space-y-6 bg-slate-50 p-4 md:p-8" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="type-large-title">{revision > 1 ? `مراجعة ${revision}` : isContract ? "عقد صيانة جديد" : "عرض سعر جديد"}</h1>
        {fromInspection && !initial && <p className="w-full rounded-2xl border border-gray-100 bg-white px-4 py-3 text-sm shadow-sm">بيانات هذه الوثيقة منقولة من المعاينة <b dir="ltr">{fromInspection.serial}</b>. راجعها قبل الحفظ، وعند الحفظ تُربط بالمعاينة.</p>}
        {prefill?.ticketId && <p className="w-full rounded-2xl border border-gray-100 bg-white px-4 py-3 text-sm shadow-sm">عرض سعر للبلاغ <bdi dir="ltr" className="tabular-nums">#{prefill.ticketNumber}</bdi>. بيانات العميل{prefill.contractRootId ? " والعقد" : ""} جاهزة، ويُربط العرض بالبلاغ عند الحفظ. <a className="underline" href="/tickets">البلاغات</a></p>}
        {prefill?.visitId && <p className="w-full rounded-2xl border border-gray-100 bg-white px-4 py-3 text-sm shadow-sm">عرض سعر لزيارة الصيانة في {prefill.projectLocation}. بيانات العقد والعميل جاهزة؛ أضف البنود والأسعار يدوياً. <a className="underline" href={`/visits?visit=${prefill.visitId}`}>عرض الزيارة</a></p>}
      </header>

      {/* ---------------- الوثيقة ---------------- */}
      <Card className={CARD}>
        <CardHeader><SectionTitle icon={FileText}>بيانات الوثيقة</SectionTitle></CardHeader>
        {/* شبكة عمودين: العنوان | الوصف، تاريخ الإصدار | يوم الاتفاق، الموقع | رابط الخرائط، الاسم الداخلي | الرقم القديم (عرض السعر: العنوان | التاريخ) */}
        <CardContent className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {field("العنوان", "title", <Input id="title" {...register("title")} />, errors.title?.message)}
          {isContract && field("الوصف تحت العنوان (بالأحمر)", "subtitle", <Input id="subtitle" {...register("meta.subtitle")} />)}
          {field("تاريخ الإصدار", "issueDate", <Input id="issueDate" type="date" {...register("issueDate", {
            // اختيار تاريخ الإصدار يملأ «انه في يوم» بيومه وتاريخه؛ ويبقى الحقل قابلاً للتعديل (عقود بتاريخ سابق أو لاحق)
            onChange: (e) => { if (isContract && e.target.value) setValue("meta.agreementDay", agreementDayLabel(e.target.value), { shouldDirty: true }); },
          })} />)}
          {isContract && field("انه في يوم /", "agreementDay", <Input id="agreementDay" placeholder="الخميس 2026/10/22" {...register("meta.agreementDay")} />)}
          {isContract && field("موقع المبنى (الكائن في)", "loc", <CreatableField id="loc" value={values.projectLocation ?? ""} options={opts.location} reg={register("projectLocation")}
            placeholder="ابحث أو اختر الحي…" addNoun="المواقع" onPick={(v) => setValue("projectLocation", v, { shouldDirty: true })} onAdd={(v) => addOption("location", v)} />)}
          {isContract && <div>
            <Label htmlFor="maps" className={`${LABEL} flex flex-wrap items-center gap-2`}>
              <MapPin aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              <span>رابط خرائط Google</span>
              <InternalBadge>داخلي، لا يُطبع في العقد</InternalBadge>
            </Label>
            <Input id="maps" type="url" inputMode="url" dir="ltr" autoComplete="off" placeholder="https://maps.app.goo.gl/…"
              aria-invalid={errors.meta?.googleMapsUrl ? true : undefined} {...register("meta.googleMapsUrl")} />
            {err(errors.meta?.googleMapsUrl?.message)}
          </div>}
          {/* اسم المبنى والرقم القديم معاً في السطر الأخير: الاسم داخلي للفريق والزيارات، ويُطبع في العقد فقط إن شُغّل «إظهار في العقد» */}
          {isContract && <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="internalName" className="flex flex-wrap items-center gap-2 text-start text-sm font-semibold text-foreground">
                <span>اسم المبنى / الفندق (اختياري)</span>
                {!values.meta?.showBuildingName && <InternalBadge>داخلي، لا يُطبع</InternalBadge>}
              </Label>
              {/* زر صغير: إظهار اسم المبنى في العقد المطبوع أو إبقاؤه داخلياً */}
              <label htmlFor="showBuildingName" className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground">
                إظهار في العقد
                <Switch id="showBuildingName" className="scale-75" checked={!!values.meta?.showBuildingName}
                  onCheckedChange={(on) => setValue("meta.showBuildingName", on, { shouldDirty: true })} />
              </label>
            </div>
            <Input id="internalName" autoComplete="off" maxLength={255} placeholder="مثل: فندق الريان، برج الياسمين"
              aria-invalid={errors.internalName ? true : undefined} {...register("internalName")} />
            {err(errors.internalName?.message)}
            {values.meta?.showBuildingName && <p className="mt-1.5 text-xs text-slate-500">{values.internalName?.trim() ? "يُطبع في العقد تحت بيانات الطرف الثاني: «اسم المبنى / …»." : "اكتب اسم المبنى ليظهر في العقد."}</p>}
          </div>}
          {/* رقم النظام السابق: خافت عمداً (تسمية عادية وخلفية رمادية) فلا يزاحم حقول العقد الجديد؛ يظهر بجوار الرقم الجديد في القوائم ويُبحث به.
              الحد وهالة التركيز وحالة الخطأ من .form-fields كما هي */}
          {isContract && field("رقم العقد القديم (اختياري)", "legacyNo",
            <Input id="legacyNo" dir="ltr" autoComplete="off" placeholder="20/48" maxLength={40}
              className="bg-slate-50! placeholder:text-slate-400 focus-visible:bg-white!"
              aria-invalid={errors.legacyContractNumber ? true : undefined} {...register("legacyContractNumber")} />,
            errors.legacyContractNumber?.message, "", "mb-2 justify-start text-start text-sm font-normal text-muted-foreground")}
        </CardContent>
      </Card>

      {/* ---------------- الطرف الثاني / العميل ---------------- */}
      <Card className={CARD}>
        {/* العنوان في البداية، ومفتاح «شركة» في الطرف المقابل من رأس البطاقة */}
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
          <SectionTitle icon={UserRound}>{isContract ? "الطرف الثاني" : "العميل"}</SectionTitle>
          {isContract && (
            // أزرار الطرف الثاني متجاورة بنفس الهيئة: «شركة» | «إضافة مالك» | «الترخيص السياحي»
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="isCompany" className={PARTY_BTN(!!values.meta?.partyIsCompany)}>
                <Switch id="isCompany" checked={!!values.meta?.partyIsCompany}
                  onCheckedChange={(on) => {
                    setValue("meta.partyIsCompany", on, { shouldDirty: true });
                    // عند الإلغاء يُفرَّغ رقم السجل فلا يبقى مخزَّناً دون أن يظهر
                    if (!on) setValue("meta.crNumber", "", { shouldDirty: true });
                  }} />
                شركة
              </label>
              {/* نفس سلوك «شركة»: تشغيل يُظهر الحقل، وإيقاف يخفيه ويفرّغ قيمته */}
              <label htmlFor="hasOwner" className={PARTY_BTN(!!values.meta?.hasOwner)}>
                <Switch id="hasOwner" checked={!!values.meta?.hasOwner}
                  onCheckedChange={(on) => {
                    setValue("meta.hasOwner", on, { shouldDirty: true });
                    if (!on) setValue("meta.ownerName", "", { shouldDirty: true });
                  }} />
                مالك
              </label>
              <label htmlFor="hasLicense" className={PARTY_BTN(showLicense)}>
                <Switch id="hasLicense" checked={showLicense}
                  onCheckedChange={(on) => {
                    setShowLicense(on);
                    if (!on) setValue("meta.tourismLicense", "", { shouldDirty: true });
                  }} />
                ترخيص سياحي
              </label>
            </div>
          )}
        </CardHeader>
        <CardContent>
          {/* شبكة عمودين: الاسم (بحث في العملاء) | الجوال، العنوان | الرقم الضريبي */}
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            <div>
              <Label htmlFor="cname" className={LABEL}>{isContract ? "السيد / الشركة" : "اسم العميل"}</Label>
              <Suggest items={clients} query={values.client?.name ?? ""} autoFirst keyOf={(c) => c.id}
                // يُخفى اقتراح العميل المرتبط حالياً فقط؛ اسم مطابق لعميل غير مرتبط يبقى مقترحاً ليُختار
                exact={(c) => (c.id === values.client?.id ? c.name : "")}
                texts={(c) => [c.name, c.phone ?? "", c.contactPerson ?? "", c.vatNumber ?? ""]}
                onPick={pickClient}
                renderItem={(c) => (
                  <>
                    <span className="block font-medium">{c.name}</span>
                    {(c.phone || c.address) && <span className="block text-xs text-muted-foreground"><bdi dir="ltr">{c.phone}</bdi>{c.phone && c.address ? " · " : ""}{c.address}</span>}
                  </>
                )}>
                {(bind) => <Input id="cname" placeholder="اكتب للبحث في العملاء أو أدخل اسماً جديداً" aria-describedby="cname-hint"
                  {...bind(register("client.name"))} />}
              </Suggest>
              {err(errors.client?.name?.message)}
              {values.client?.name?.trim() && (
                <p id="cname-hint" className="mt-1.5 text-xs text-muted-foreground" aria-live="polite">
                  {values.client?.id ? (
                    <>
                      {values.client.name.trim() !== linkedName.trim()
                        ? <>سيُعدَّل اسم العميل المرتبط من «{linkedName}» إلى «{values.client.name.trim()}» في سجله وكل وثائقه عند الحفظ. </>
                        : "عميل محفوظ: تعديل بياناته هنا يحدّث سجله. "}
                      <button type="button" className="font-medium text-primary hover:underline" onClick={unlinkClient}>عميل جديد بدلاً منه</button>
                    </>
                  )
                    : phoneMatch ? <>الجوال مسجل للعميل «{phoneMatch.name}»: تُربط الوثيقة به عند الحفظ ببياناته المحفوظة.</>
                    : "عميل جديد: يُضاف إلى العملاء عند الحفظ."}
                </p>
              )}
            </div>
            {field("الجوال", "cphone", (
              <>
                <Input id="cphone" dir="ltr" inputMode="tel" aria-describedby={phoneMatch ? "cphone-match" : undefined} {...register("client.phone")} />
                {phoneMatch && (
                  <p id="cphone-match" className="mt-1.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground" aria-live="polite">
                    <span>رقم عميل مسجل.</span>
                    <button type="button" className="font-medium text-primary hover:underline" onClick={() => pickClient(phoneMatch)}>ربط به الآن</button>
                  </p>
                )}
              </>
            ))}
            {field("العنوان", "caddr", <Input id="caddr" {...register("client.address")} />)}
            {field("الرقم الضريبي", "cvat", <Input id="cvat" dir="ltr" {...register("client.vatNumber")} />)}
            {/* عرض السعر لعميل له مبانٍ: لأي مبنى العرض (يُطبع تحت اسم العميل) */}
            {sites && sites.length > 0 && (
              <div className="md:col-span-2">
                <Label htmlFor="qsite" className={LABEL}>المبنى <span className="text-xs font-normal text-muted-foreground">(اختياري، يُطبع في العرض)</span></Label>
                <select id="qsite" className={SELECT} value={values.meta?.buildingId ?? ""} onChange={(e) => pickSite(e.target.value)}>
                  <option value="">— بدون تحديد —</option>
                  {sites.map((b) => <option key={b.id} value={b.id}>{b.title} · {b.contract ? `عقد ${b.contract.serial ?? "(مسودة)"}` : "بدون عقد فعّال"}</option>)}
                  {/* مبنى حُذف بعد حفظ العرض: يبقى نصه المحفوظ */}
                  {values.meta?.buildingId && !sites.some((b) => b.id === values.meta?.buildingId) && <option value={values.meta.buildingId}>{values.meta.site}</option>}
                </select>
                {values.meta?.site && <p className="mt-1.5 text-xs text-muted-foreground">يُطبع: «الموقع : {values.meta.site}{values.meta.siteContract ? ` · رقم العقد : ${values.meta.siteContract}` : ""}»{values.meta.siteContract && !values.fromVisit ? "، ويُربط العرض بالعقد عند الحفظ." : "."}</p>}
              </div>
            )}
          </div>
          {/* بيانات الشركة والمالك معاً في حاوية فرعية هادئة، تظهر عند الحاجة فقط */}
          {isContract && (values.meta?.partyIsCompany || values.meta?.hasOwner || showLicense) && (
            <div className="mt-4 grid grid-cols-1 gap-6 rounded-2xl border border-slate-100 bg-slate-50/50 p-5 md:grid-cols-2">
              {values.meta?.partyIsCompany && (
                <div>
                  <Label htmlFor="crNumber" className={LABEL}>رقم السجل التجاري <span className="text-red-600">*</span></Label>
                  <Input id="crNumber" dir="ltr" autoComplete="off" aria-required="true" {...register("meta.crNumber")} />
                  {err(errors.meta?.crNumber?.message)}
                </div>
              )}
              {values.meta?.hasOwner && (
                <div>
                  <Label htmlFor="ownerName" className={LABEL}>المالك <span className="text-red-600">*</span></Label>
                  <Input id="ownerName" autoComplete="off" aria-required="true" aria-describedby="ownerName-hint" {...register("meta.ownerName")} />
                  {err(errors.meta?.ownerName?.message)}
                  <p id="ownerName-hint" className="mt-1.5 text-xs text-slate-500">عند إضافة مالك يُسمّى الطرف الثاني «المستفيد» ويظهر وحده في التوقيع.</p>
                </div>
              )}
              {showLicense && (
                <div>
                  <Label htmlFor="tourismLicense" className={LABEL}>رقم الترخيص السياحي</Label>
                  <Input id="tourismLicense" dir="ltr" autoComplete="off" aria-describedby="tl-hint" {...register("meta.tourismLicense")} />
                  {err(errors.meta?.tourismLicense?.message)}
                  <p id="tl-hint" className="mt-1.5 text-xs text-slate-500">لهذا المبنى فقط (للعميل مبانٍ بتراخيص مختلفة). يظهر في العقد تحت بيانات الطرف الثاني، وفي شهادة الدفاع المدني ضمن الملحقات.</p>
                </div>
              )}
            </div>
          )}
          {/* حارس المبنى: جهة الاتصال البديلة للفني (داخلي، لا يُطبع) */}
          {isContract && (
            <fieldset className="mt-6 rounded-2xl border border-dashed border-slate-200 p-5">
              <legend className="flex flex-wrap items-center gap-2 px-1 text-sm font-semibold text-foreground">
                <ShieldCheck aria-hidden="true" className="size-4 text-amber-600" />حارس المبنى
                <InternalBadge>داخلي، لا يُطبع في العقد</InternalBadge>
              </legend>
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {field("اسم الحارس", "guardName", <Input id="guardName" autoComplete="off" {...register("meta.guardName")} />, errors.meta?.guardName?.message)}
                {field("جوال الحارس", "guardPhone", <Input id="guardPhone" dir="ltr" inputMode="tel" autoComplete="off" placeholder="05XXXXXXXX" {...register("meta.guardPhone")} />, errors.meta?.guardPhone?.message)}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">يظهر للفني في بطاقة الزيارة كجهة اتصال بديلة عند تعذّر الوصول للمالك، مع اتصال وواتساب مباشر.</p>
            </fieldset>
          )}
        </CardContent>
      </Card>

      {/* ================= العقد ================= */}
      {isContract && <>
        <Card className={CARD}>
          <CardHeader><SectionTitle icon={Building2}>المصاعد والمنشأة والمدة والقيمة</SectionTitle></CardHeader>
          {/* شبكة واحدة بعمودين بلا فواصل: العدد | الوقفات، النوع | الحمولة، نوع الباب | حجم الباب،
            نشاط المنشأة (بعرض البطاقة)، البداية | النهاية، القيمة | شاملة الضريبة، ثم إجمالي العقد */}
          <CardContent className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {fieldM("عدد المصاعد", "ec", <NumberStepper id="ec" label="عدد المصاعد" min={1} value={values.meta?.elevatorsCount != null ? String(values.meta.elevatorsCount) : ""} onChange={(v) => setValue("meta.elevatorsCount", numOrUndef(v), { shouldDirty: true, shouldValidate: true })} />, errors.meta?.elevatorsCount?.message)}
            {fieldM("عدد الوقفات", "st", <NumberStepper id="st" label="عدد الوقفات" min={1} value={values.meta?.stops ?? ""} onChange={(v) => setValue("meta.stops", v, { shouldDirty: true })} />)}
            {fieldM("نوع المصعد", "et", <CreatableField id="et" value={values.meta?.elevatorType ?? ""} options={opts.elevator_type} reg={register("meta.elevatorType")}
              placeholder="ابحث أو اختر النوع…" addNoun="أنواع المصاعد" onPick={(v) => setValue("meta.elevatorType", v, { shouldDirty: true })} onAdd={(v) => addOption("elevator_type", v)} />)}
            {fieldM("الحمولة", "cap", <OptionSelect id="cap" value={values.meta?.capacity ?? ""} options={CAPACITY_OPTIONS} onChange={(v) => setValue("meta.capacity", v, { shouldDirty: true })} />)}
            {fieldM("نوع الباب", "dt", <OptionSelect id="dt" value={values.meta?.doorType ?? ""} options={opts.door_type} addLabel="إضافة نوع جديد" onChange={(v) => setValue("meta.doorType", v, { shouldDirty: true })} onAdd={(v) => addOption("door_type", v)} />)}
            {fieldM("حجم الباب", "ds", <OptionSelect id="ds" value={values.meta?.doorSize ?? ""} options={opts.door_size} addLabel="إضافة حجم جديد" onChange={(v) => setValue("meta.doorSize", v, { shouldDirty: true })} onAdd={(v) => addOption("door_size", v)} />)}
            {fieldM("نشاط المنشأة", "act", (
              <>
                <Input id="act" list="activity-options" placeholder="فندق، سكني، تجاري …" {...register("meta.attachments.activity")} />
                <datalist id="activity-options">{["فندق", "سكني", "تجاري", "مكاتب", "مستشفى", "مدرسة", "مجمع سكني", "شقق مخدومة"].map((a) => <option key={a} value={a} />)}</datalist>
              </>
            ), undefined, "col-span-1 md:col-span-2")}
            {fieldM("بداية العقد", "sd", <Input id="sd" type="date" {...register("meta.startDate", {
              // اختيار البداية يملأ النهاية بسنة كاملة (اليوم السابق لذكرى البداية، كالعقود السعودية المعتادة)؛ وتبقى النهاية قابلة للتعديل
              onChange: (e) => { if (e.target.value) setValue("meta.endDate", contractEnd(e.target.value), { shouldDirty: true, shouldValidate: true }); },
            })} />, errors.meta?.startDate?.message)}
            {fieldM("نهاية العقد", "ed", <Input id="ed" type="date" {...register("meta.endDate")} />, errors.meta?.endDate?.message)}
            {/* القيمة (قابلة للتعديل) | القيمة شاملة الضريبة (محسوبة للقراءة فقط، داخلية لا تُطبع ولا تُحفظ) */}
            <div>
              <Label htmlFor="ppe" className={`${LABEL_MEDIUM} min-h-6`}>قيمة العقد للمصعد الواحد (غير شامل الضريبة)</Label>
              <Input id="ppe" type="number" step="any" dir="ltr" {...register("meta.pricePerElevator", { setValueAs: numOrUndef })} />
              {err(errors.meta?.pricePerElevator?.message)}
            </div>
            <div>
              <Label htmlFor="ppe-vat" className={`${LABEL_MEDIUM} min-h-6 flex-wrap gap-2`}>
                <span>القيمة (شامل الضريبة {vatRate}%)</span>
                <InternalBadge>داخلي، لا يُطبع في العقد</InternalBadge>
              </Label>
              <Input id="ppe-vat" readOnly dir="ltr" placeholder="—"
                className="cursor-not-allowed bg-slate-50/50! text-muted-foreground tabular-nums"
                value={values.meta?.pricePerElevator != null ? money(withVat(values.meta.pricePerElevator)) : ""} />
            </div>
            {values.meta?.pricePerElevator != null && (
              <p className="col-span-1 flex min-h-11 flex-wrap items-center gap-x-1.5 rounded-xl border border-border bg-muted/50 px-4 py-2.5 text-sm md:col-span-2" aria-live="polite">
                <span className="text-muted-foreground">إجمالي العقد:</span> <b dir="ltr" className="tabular-nums">{money(cTotals.subtotal)}</b> <span className="text-muted-foreground">— {tafqeetSar(cTotals.subtotal)}</span>
              </p>
            )}
          </CardContent>
        </Card>

        <Card className={CARD}>
          <CardHeader><SectionTitle icon={BadgePercent} internal="داخلي، لا يُطبع في العقد">المندوب والعمولة</SectionTitle></CardHeader>
          {/* المندوب، ثم النسبة | المبلغ، ثم إضافة مندوب جديد في حاوية فرعية، وملاحظة التسليم في الذيل */}
          <CardContent className="grid grid-cols-1 gap-6">
            <div>
              <Label htmlFor="agent" className={LABEL_MEDIUM}>المندوب (إن جاء العقد عن طريقه)</Label>
              <select id="agent" className={SELECT} value={values.commission?.agentId ?? ""} onChange={(e) => pickAgent(e.target.value)}>
                <option value="">— بدون مندوب —</option>
                {agentList.filter((a) => a.active || a.id === values.commission?.agentId).map((a) => <option key={a.id} value={a.id}>{a.name}{a.active ? "" : " (موقوف)"}</option>)}
              </select>
            </div>
            <div>
              <CommissionFields id="cm" base={cTotals.subtotal} value={cValue} onChange={changeCommission} disabled={!values.commission?.agentId} />
              {err(errors.commission?.percent?.message)}
            </div>
            <div className="mt-2 grid grid-cols-1 items-end gap-4 rounded-2xl border border-slate-100 bg-slate-50 p-5 md:grid-cols-12">
              <div className="md:col-span-5"><Label htmlFor="qn" className={LABEL_MEDIUM}>مندوب جديد: الاسم</Label><Input id="qn" value={quick.name} onChange={(e) => setQuick((q) => ({ ...q, name: e.target.value }))} /></div>
              <div className="md:col-span-4"><Label htmlFor="qp" className={LABEL_MEDIUM}>الجوال</Label><Input id="qp" dir="ltr" inputMode="tel" value={quick.phone} onChange={(e) => setQuick((q) => ({ ...q, phone: e.target.value }))} /></div>
              <Button type="button" variant="outline" className="h-11 w-full rounded-xl md:col-span-3" disabled={quick.busy || !quick.name.trim()} onClick={quickAddAgent}>
                <Plus data-icon="inline-start" />إضافة المندوب
              </Button>
              {quick.err && <p role="alert" className="text-xs text-red-600 md:col-span-12">{quick.err}</p>}
            </div>
            <p className="mt-4 text-center text-xs text-slate-500">تسجيل تسليم العمولة (كلها أو على دفعات) يتم من صفحة العقد أو صفحة المندوب بعد اعتماد العقد.</p>
          </CardContent>
        </Card>

        <Card className={CARD}>
          <CardHeader><SectionTitle icon={ClipboardCheck} internal="داخلي، لا يُطبع في العقد">حالة العقد والسداد</SectionTitle></CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div>
              <Label htmlFor="tstate" className={LABEL}>حالة العقد</Label>
              <select id="tstate" className={SELECT} {...register("tracking.state")}>
                {CONTRACT_STATES.map((k) => <option key={k} value={k}>{STATE_LABEL[k]}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="tnote" className={LABEL}>ملاحظة السداد</Label>
              <Input id="tnote" maxLength={500} placeholder="مثال: سيُسدَّد على دفعتين" {...register("tracking.paymentNote")} />
            </div>
            <p className="text-xs text-muted-foreground md:col-span-2 md:self-end">حالة السداد تُحسب من المطالبات والتحصيلات في السجل المالي بعد اعتماد العقد.</p>
            <InstallmentsFields idPrefix="tinst" labelClass={LABEL} billable={billableOf(cTotals.total, Number(values.vatRate) || 0)}
              total={values.tracking?.installmentsTotal ?? 0}
              onChange={(total) => setValue("tracking.installmentsTotal", total, { shouldDirty: true })} />
            <div className="flex items-start justify-between gap-4 rounded-2xl border border-gray-100 bg-slate-50 px-4 py-3 md:col-span-3">
              <div className="min-w-0">
                <Label htmlFor="tvisits" className="justify-start text-start text-sm font-semibold text-foreground">يتطلب زيارات دورية (إعداد داخلي فقط)</Label>
                <p id="tvisits-hint" className="mt-1 text-xs text-muted-foreground">إذا تم التعطيل، فلن يتم جدولة أي زيارات صيانة لهذا العقد، وسيقتصر على رفع المعاملات.</p>
              </div>
              <Switch id="tvisits" aria-describedby="tvisits-hint" checked={values.tracking?.periodicVisits ?? true}
                onCheckedChange={(v) => setValue("tracking.periodicVisits", v, { shouldDirty: true })} />
            </div>
            <p className="text-xs text-muted-foreground md:col-span-3">يمكن تغييرها في أي وقت من صفحة العقد، حتى بعد الاعتماد.</p>
          </CardContent>
        </Card>

        <Card className={CARD}>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
            <SectionTitle icon={ListOrdered}>بنود العقد</SectionTitle>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" onClick={() => clauses.append({ kind: "text", body: "" })}><Plus className="ms-1 size-4" /> بند نص</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => clauses.append({ kind: "specs", body: "", rows: [{ label: "", value: "" }] })}>+ مواصفات</Button>
              <Button type="button" size="sm" variant="outline" onClick={() => clauses.append({ kind: "checklist", body: "", groups: [{ title: "", items: [""] }] })}>+ قوائم فحص</Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              تُكتب المتغيرات داخل النص بين قوسين مزدوجين مثل <code dir="ltr">{"{{elevatorsCount}}"}</code> فتُستبدل بقيمتها وتظهر بالأحمر في العقد. الأرقام تُرقَّم تلقائياً.
            </p>
            {arrErr(errors.clauses) && err(arrErr(errors.clauses))}
            {clauses.fields.map((f, i) => {
              const c = values.clauses?.[i];
              return (
                <div key={f.id} className="space-y-2 rounded-2xl border border-gray-100 bg-slate-50/60 p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex size-7 items-center justify-center rounded-full bg-[#dad7cd]/60 text-sm font-bold text-[#344e41] tabular-nums">{i + 1}</span>
                    <span className="text-xs text-muted-foreground">{c?.kind === "specs" ? "مواصفات" : c?.kind === "checklist" ? "قوائم فحص" : "نص"}</span>
                    {/* أدوات البند معاً: تنتقل كلها لسطر جديد على الجوال بدل أن تتفرق */}
                    <div className="ms-auto flex items-center gap-1">
                    <select aria-label="إدراج متغير" className="w-36 px-3 text-sm" value=""
                      onChange={(e) => { if (e.target.value) setValue(`clauses.${i}.body`, `${getValues(`clauses.${i}.body`)} {{${e.target.value}}}`.trim(), { shouldDirty: true }); }}>
                      <option value="">إدراج متغير…</option>
                      {VARIABLES.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
                    </select>
                    <Button type="button" size="icon" variant="ghost" aria-label="تحريك للأعلى" disabled={i === 0} onClick={() => clauses.move(i, i - 1)}><ArrowUp className="size-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label="تحريك للأسفل" disabled={i === clauses.fields.length - 1} onClick={() => clauses.move(i, i + 1)}><ArrowDown className="size-4" /></Button>
                    <Button type="button" size="icon" variant="ghost" aria-label={`حذف البند ${i + 1}`} onClick={() => clauses.remove(i)}><Trash2 className="size-4" /></Button>
                    </div>
                  </div>
                  <Textarea rows={c?.kind === "text" ? 3 : 2} aria-label={`نص البند ${i + 1}`} {...register(`clauses.${i}.body`)} />
                  {err(errors.clauses?.[i]?.body?.message)}
                  {c?.kind === "specs" && (
                    <LinesEditor label="المواصفات" rows={5} initial={specsToText(c.rows)} hint="كل سطر: الوصف : القيمة (يمكن استخدام المتغيرات في القيمة)"
                      onParse={(t) => setValue(`clauses.${i}.rows`, textToSpecs(t), { shouldDirty: true })} />
                  )}
                  {c?.kind === "checklist" && (
                    <LinesEditor label="قوائم الفحص" rows={12} initial={groupsToText(c.groups)} hint="سطر يبدأ بـ • عنوان مجموعة، والأسطر التي تليه بنودها (تُرقَّم تلقائياً)"
                      onParse={(t) => setValue(`clauses.${i}.groups`, textToGroups(t), { shouldDirty: true })} />
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card className={CARD}>
          <CardHeader><SectionTitle icon={Paperclip}>مرفقات العقد</SectionTitle></CardHeader>
          <CardContent className="space-y-4">
            <fieldset>
              <legend className="mb-2 text-sm font-medium">المستندات التي تُصدَر مع العقد</legend>
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <label className="flex items-center gap-2"><input type="checkbox" {...register("meta.attachments.commitment")} /> مشهد والتزام</label>
                <label className="flex items-center gap-2"><input type="checkbox" {...register("meta.attachments.fireCert")} /> شهادة إنزال مصعد (الدفاع المدني)</label>
                <label className="flex items-center gap-2"><input type="checkbox" {...register("meta.attachments.techReport")} /> تقرير فني بسلامة المصاعد</label>
              </div>
            </fieldset>
            <div className="grid gap-4 md:grid-cols-2">
              {field("اسم المبنى / المنشأة", "bn", <Input id="bn" placeholder={values.client?.name || "الافتراضي: اسم العميل"} {...register("meta.attachments.buildingName")} />)}
              <div>
                <span className={LABEL}>السجل التجاري في الملحقات</span>
                <p className="flex min-h-10 items-center rounded-xl border border-dashed border-border px-3 text-sm text-muted-foreground" aria-live="polite">
                  {values.meta?.partyIsCompany && values.meta?.crNumber?.trim()
                    ? <>يُطبع تلقائياً: <bdi dir="ltr" className="ms-1 font-semibold text-foreground">{values.meta.crNumber.trim()}</bdi></>
                    : "يُؤخذ تلقائياً من رقم السجل التجاري للطرف الثاني (فعّل «شركة»)."}
                </p>
              </div>
            </div>
            <details>
              <summary className="cursor-pointer text-sm font-medium">بنود التقرير الفني ({TECH_CHECKS.length - (values.meta?.attachments?.techSkip?.length ?? 0)} من {TECH_CHECKS.length} معلَّمة)</summary>
              <p className="mt-2 text-xs text-muted-foreground">كل البنود معلَّمة (√) كما في نموذجكم. أزل العلامة عن بند لم يُفحص فيظهر فارغاً في التقرير.</p>
              <div className="mt-2 grid gap-1 text-sm md:grid-cols-2">
                {TECH_CHECKS.map((t, i) => {
                  const skip = values.meta?.attachments?.techSkip ?? [];
                  return (
                    <label key={i} className="flex items-start gap-2">
                      <input type="checkbox" className="mt-1" checked={!skip.includes(i)}
                        onChange={(e) => setValue("meta.attachments.techSkip", e.target.checked ? skip.filter((x) => x !== i) : [...skip, i].sort((a, b) => a - b), { shouldDirty: true })} />
                      <span>{i + 1}. {t}</span>
                    </label>
                  );
                })}
              </div>
            </details>
            <p className="text-xs text-muted-foreground">يُضاف تلقائياً: توقيع مدير الصيانة وختم الشركة، وتوقيع المدير الفني الثابت.</p>
          </CardContent>
        </Card>
      </>}

      {/* ================= عرض السعر ================= */}
      {!isContract && <>
        <Card className={CARD}>
          <CardHeader className="flex-row items-center justify-between">
            <SectionTitle icon={Package}>الأصناف</SectionTitle>
            <div className="flex flex-wrap items-start gap-2">
              {/* المكتبة تبقى مفتوحة: كل إضافة أو تغيير كمية ينعكس فوراً على الأصناف خلفها */}
              {library.view && <CatalogPicker items={catalog} lines={values.items ?? []}
                onAdd={(it) => {
                  // السطر الفارغ الوحيد (بداية العرض) يحلّ محله البند المختار بدل أن يبقى فارغاً فيمنع الاعتماد
                  const cur = getValues("items") ?? [];
                  const row = { description: it.description, unit: it.unit, quantity: 1, unitPrice: it.unitPrice, catalogItemId: it.id, ...(it.unitCost == null ? {} : { unitCost: it.unitCost }) };
                  if (cur.length === 1 && !cur[0].description?.trim() && !Number(cur[0].unitPrice)) items.replace([row]); else items.append(row);
                }}
                onQuantity={(i, qty) => {
                  if (qty > 0) { setValue(`items.${i}.quantity`, qty, { shouldDirty: true, shouldValidate: true }); return; }
                  // آخر صنف لا يُحذف بل يعود سطراً فارغاً (العرض يحتاج صنفاً واحداً على الأقل)
                  if ((getValues("items") ?? []).length === 1) items.replace([{ description: "", unit: QUOTE_DEFAULTS.unit, quantity: 1, unitPrice: 0 }]);
                  else items.remove(i);
                }} />}
              {library.view && <InstallationPicker onInsert={insertInstallation} />}
              <button type="button" className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-secondary/40 px-4 text-sm font-medium text-primary transition-colors hover:bg-secondary/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" onClick={() => items.append({ description: "", unit: QUOTE_DEFAULTS.unit, quantity: 1, unitPrice: 0 })}><Plus aria-hidden="true" className="size-4" />بند حر</button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {arrErr(errors.items) && err(arrErr(errors.items))}
            {/* بطاقة لكل صنف: الوصف بعرض البطاقة والحذف في زاويتها (أعلى اليسار RTL)، ثم شبكة الأرقام بخمسة أعمدة متساوية.
                وقبل كل مرحلة عنوانها (lib/quote-sections.ts، التقسيم نفسه في الـ PDF) */}
            {withSections(items.fields.map((f, i) => ({ f, i, section: values.items?.[i]?.section }))).map((row) => {
              if (row.kind === "header") {
                const group = stageRange(row.start, row.end).map((k) => values.items?.[k]);
                const total = group.reduce((t, g) => t + lineAmounts({ quantity: Number(g?.quantity) || 0, unitPrice: Number(g?.unitPrice) || 0 }, 0).total, 0);
                return <StageHeaderRow key={`h-${items.fields[row.start].id}-${row.title}`} title={row.title} other={row.other} count={group.length} total={total}
                  onRename={(name) => setStage(row.start, row.end, name)} onUngroup={() => setStage(row.start, row.end, undefined)} onRemove={() => removeStage(row.start, row.end, row.title)} />;
              }
              const { f, i } = row.item;
              const it = values.items?.[i];
              const l = lineAmounts({ quantity: it?.quantity || 0, unitPrice: it?.unitPrice || 0 }, Number(values.vatRate) || 0);
              const lp = lineProfit({ quantity: it?.quantity || 0, unitPrice: it?.unitPrice || 0, unitCost: it?.unitCost });
              const small = "mb-1.5 block text-center text-xs font-medium text-muted-foreground";
              return (
                <div key={f.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-5">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <Suggest items={catalog} query={it?.description ?? ""} keyOf={(c) => c.id} exact={(c) => c.description}
                        texts={(c) => [c.description, c.category]} onPick={(c) => fillLine(i, c)}
                        renderItem={(c) => (
                          <>
                            <span className="line-clamp-2 block">{c.description}</span>
                            <span className="mt-0.5 block text-xs text-muted-foreground">{c.unit} · بيع <b dir="ltr" className="tabular-nums">{money(c.unitPrice)}</b>{c.unitCost != null && <> · شراء <b dir="ltr" className="tabular-nums">{money(c.unitCost)}</b></>}{c.category && ` · ${c.category}`}</span>
                          </>
                        )}>
                        {(bind) => <Textarea rows={2} placeholder={library.view ? "اسم الصنف / وصف العمل (اكتب للبحث في المكتبة)" : "اسم الصنف / وصف العمل"} aria-label={`اسم الصنف ${i + 1}`} {...bind(register(`items.${i}.description`))} />}
                      </Suggest>
                      {err(errors.items?.[i]?.description?.message)}
                    </div>
                    <Button type="button" size="icon" variant="ghost" className="size-10 shrink-0 rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-600" aria-label={`حذف الصنف ${i + 1}`} onClick={() => items.remove(i)}><Trash2 className="size-4" /></Button>
                  </div>
                  {library.add && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <button type="button" className="cursor-pointer font-medium text-primary hover:underline" onClick={() => saveToLibrary(i)}>حفظ هذا البند في المكتبة</button>
                    {libMsg?.i === i && <span role="status" className={libMsg.bad ? "text-red-600" : "text-green-700"}>{libMsg.text}</span>}
                  </div>}

                  <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-5">
                    <div>
                      <label htmlFor={`qty-${i}`} className={small}>الكمية</label>
                      <Input id={`qty-${i}`} type="number" step="any" dir="ltr" className="text-center!" {...register(`items.${i}.quantity`, { valueAsNumber: true })} />
                      {err(errors.items?.[i]?.quantity?.message)}
                    </div>
                    <div>
                      <label htmlFor={`unit-${i}`} className={small}>الوحدة</label>
                      <OptionSelect id={`unit-${i}`} value={it?.unit ?? ""} options={unitList} placeholder="الوحدة" addLabel="وحدة جديدة…"
                        onChange={(v) => setValue(`items.${i}.unit`, v, { shouldDirty: true, shouldValidate: true })} onAdd={addUnit} />
                      {err(errors.items?.[i]?.unit?.message)}
                    </div>
                    <div>
                      <label htmlFor={`price-${i}`} className={small}>سعر الوحدة</label>
                      <Input id={`price-${i}`} title="سعر البيع للعميل (للوحدة)" type="number" step="any" dir="ltr" className="text-center!" {...register(`items.${i}.unitPrice`, { valueAsNumber: true })} />
                    </div>
                    {/* التكلفة داخلية: تظهر هنا وفي «النسخة الداخلية» فقط ولا تصل للعميل */}
                    <div>
                      <label htmlFor={`cost-${i}`} className={small}>التكلفة <span className="font-normal">(اختياري)</span></label>
                      <Input id={`cost-${i}`} type="number" step="any" min={0} dir="ltr" placeholder="—" className="text-center!" {...register(`items.${i}.unitCost`, { setValueAs: numOrUndef })} />
                      {err(errors.items?.[i]?.unitCost?.message)}
                    </div>
                    <div className="col-span-2 md:col-span-1">
                      <span className={small}>الإجمالي</span>
                      <output htmlFor={`qty-${i} price-${i}`} dir="ltr" className="flex h-11 items-center justify-center rounded-xl border border-slate-200 bg-white font-bold tabular-nums">{money(l.total)}</output>
                    </div>
                  </div>
                  {lp.profit != null && (
                    <p aria-live="polite" className={`mt-3 text-xs ${lp.profit < 0 ? "font-semibold text-red-600" : "text-muted-foreground"}`}>
                      الربح: <b dir="ltr" className="tabular-nums">{money(lp.profit)}</b>{lp.margin != null && <> ({(lp.margin * 100).toFixed(1)}%)</>}
                    </p>
                  )}
                </div>
              );
            })}

            {/* الملخص بعرض البطاقة: كل صف تسميته وحدها يميناً، وفي الطرف الأيسر [الحقل][القيمة] معاً؛
                القيم في عمود بعرض ثابت ومحاذاة يمنى (أرقام LTR) فتصطف الفواصل العشرية عمودياً في كل الصفوف */}
            <dl aria-live="polite" className="mt-6 w-full rounded-2xl border border-slate-100 bg-slate-50/70 px-6 py-4 text-sm">
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground">السعر الإجمالي</dt>
                <dd className="flex items-center justify-end gap-4">
                  <span dir="ltr" className={NUM}>{money(qTotals.gross)}</span>
                </dd>
              </div>
              {/* الخصم مبلغ يُطرح قبل الضريبة؛ صفّه في الوثيقة المطبوعة يظهر فقط إن كان أكبر من صفر */}
              <div className="py-2">
                <div className="flex items-center justify-between">
                  <dt className="flex items-center gap-2 text-muted-foreground">
                    <label htmlFor="discount">الخصم</label>
                    {discountPct !== null && <span className="text-xs tabular-nums" title="نسبة داخلية لا تظهر للعميل">({discountPct}%)</span>}
                  </dt>
                  <dd className="flex items-center justify-end gap-4">
                    <Input id="discount" aria-label="مبلغ الخصم" aria-invalid={errors.meta?.discount ? true : undefined}
                      className="h-9! min-h-9! w-24 shrink-0 rounded-lg text-center!" type="number" step="any" min={0} dir="ltr" placeholder="0"
                      {...register("meta.discount", { setValueAs: numOrUndef })} />
                    <span dir="ltr" className={NUM}>{qTotals.discount > 0 ? `− ${money(qTotals.discount)}` : money(0)}</span>
                  </dd>
                </div>
                {err(errors.meta?.discount?.message)}
              </div>
              <div className="flex items-center justify-between py-2">
                <dt className="text-muted-foreground"><label htmlFor="vat">الضريبة (%)</label></dt>
                <dd className="flex items-center justify-end gap-4">
                  <Input id="vat" aria-label="نسبة الضريبة %" className="h-9! min-h-9! w-20 shrink-0 rounded-lg text-center!" type="number" step="any" min={0} max={100} dir="ltr" {...register("vatRate", { valueAsNumber: true })} />
                  <span dir="ltr" className={NUM}>{money(qTotals.vatAmount)}</span>
                </dd>
              </div>
              <div className="mt-2 flex items-center justify-between border-t border-slate-200 py-2 pt-4 text-lg font-semibold">
                <dt>الإجمالي شامل الضريبة</dt>
                <dd className="flex items-center justify-end gap-4">
                  <span aria-hidden="true" className="text-sm font-normal text-muted-foreground">⃁</span>
                  {/* الكسر بحجم الصفوف الأخرى فتقع الفاصلة العشرية على الخط نفسه رغم كِبَر الرقم */}
                  <span dir="ltr" className={`${NUM} text-primary`}>{money(qTotals.total).replace(/\.\d+$/, "")}<span className="text-sm">{money(qTotals.total).match(/\.\d+$/)?.[0]}</span></span>
                </dd>
              </div>
              {/* الربح = البيع بعد الخصم − التكلفة، للأصناف المعروفة التكلفة فقط (صنف بلا تكلفة لا يُحسب ربحه صفراً) */}
              <div className="mt-2 border-t border-slate-200 py-2 pt-4">
                <div className="flex items-center justify-between">
                  <dt className="flex items-center gap-2 font-medium">الربح المتوقع <InternalBadge>داخلي</InternalBadge></dt>
                  <dd className="flex items-center justify-end gap-4">
                    {hasCost && pTotals.margin != null && <span className="text-xs text-muted-foreground tabular-nums">({Number((pTotals.margin * 100).toFixed(1))}%)</span>}
                    <span dir="ltr" className={`${NUM} ${hasCost && pTotals.profit < 0 ? "text-red-600" : ""}`}>{hasCost ? money(pTotals.profit) : "—"}</span>
                  </dd>
                </div>
                {!hasCost ? <p className="mt-1 text-xs text-muted-foreground">أدخل تكلفة الأصناف ليُحسب الربح.</p>
                  : pTotals.unknown > 0 && <p className="mt-1 text-xs text-muted-foreground">{pTotals.unknown} {pTotals.unknown === 1 ? "صنف بلا" : "أصناف بلا"} تكلفة: لا {pTotals.unknown === 1 ? "يدخل" : "تدخل"} في الربح.</p>}
              </div>
            </dl>
          </CardContent>
        </Card>
        <Card className={CARD}>
          <CardHeader><SectionTitle icon={StickyNote}>ملاحظات</SectionTitle></CardHeader>
          <CardContent>
            <RichNotesEditor label="ملاحظات" value={values.meta?.notes ?? ""} onChange={(v) => setValue("meta.notes", v, { shouldDirty: true })} />
          </CardContent>
        </Card>
        <Card className={CARD}>
          <CardHeader><SectionTitle icon={ClipboardCheck} internal="داخلي، لا يُطبع في العرض">حالة العرض</SectionTitle></CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div>
              <Label htmlFor="qstatus" className={LABEL}>حالة عرض السعر</Label>
              <select id="qstatus" className={SELECT} {...register("quoteTracking.status")}>
                {QUOTE_STATUSES.map((k) => <option key={k} value={k}>{QUOTE_LABEL[k]}</option>)}
              </select>
            </div>
            <div>
              <Label htmlFor="qnote" className={LABEL}>ملاحظة</Label>
              <Input id="qnote" maxLength={500} placeholder="مثال: أُرسل بالواتساب" {...register("quoteTracking.note")} />
            </div>
            <div className="md:col-span-2 text-sm">
              {values.quoteTracking?.contractRootId ? (
                <div className="flex flex-wrap items-center gap-3">
                  <span>مرتبط بالعقد: <b dir="ltr">{linkLabel || "عقد"}</b></span>
                  {!values.fromVisit && <Button type="button" size="sm" variant="outline" onClick={() => {
                    setValue("quoteTracking.contractRootId", "", { shouldDirty: true });
                    setValue("meta.siteContract", "", { shouldDirty: true });   // لا يُطبع رقم عقد فُكّ ربطه
                  }}>فك الربط</Button>}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">لربط العرض بعقد: أنشئه من صفحة العقد (زر «عرض سعر جديد لهذا العقد»)، أو اختر العقد من صفحة العرض بعد حفظه.</p>
              )}
            </div>
          </CardContent>
        </Card>
      </>}

      {error && !previewOpen && <p role="alert" className="text-sm text-red-600">{error}</p>}

      {/* Shell clearance already includes the safe area; toolbar padding is ordinary spacing. */}
      <div className="sticky bottom-[var(--app-nav-clearance,0px)] -mx-4 flex flex-wrap items-center gap-3 border-t glass-surface p-4 md:-mx-8 md:px-8">
        {values.id && <Button type="button" variant="ghost" className="h-11 rounded-xl px-4 text-red-700 hover:bg-red-50 hover:text-red-800" disabled={busy} onClick={deleteThisDraft}>{revision > 1 ? "حذف مسودة المراجعة" : "حذف المسودة"}</Button>}
        {/* الإجراءان في نهاية الشريط (يسار في RTL): الثانوي ثم الأساسي في الطرف */}
        <div className="ms-auto flex flex-wrap items-center gap-3">
          <Button type="button" variant="secondary" className="h-11 rounded-xl px-6 font-semibold" disabled={busy} onClick={form.handleSubmit(saveDraftOnly)}>حفظ كمسودة</Button>
          <Button type="button" variant="default" className="h-11 rounded-xl px-6 font-bold" onClick={form.handleSubmit(() => { setError(null); setPreviewOpen(true); })}>{canApprove ? "معاينة واعتماد" : "معاينة"}</Button>
        </div>
      </div>

      <DraftPreviewModal open={previewOpen} onOpenChange={setPreviewOpen} data={previewData} onConfirm={canApprove ? confirmAndLock : undefined} confirming={busy} error={error} />
    </div>
  );
}
