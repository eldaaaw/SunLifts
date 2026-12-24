"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ChevronRight, Loader2, Plus, Trash2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { fieldClassName } from "@/components/ui/field";
import { money } from "@/lib/totals";
import { INSTALLATION_TYPES, INSTALLATION_UNITS, installationSchema, lineCents, riyals, suggestedName, type Installation } from "@/lib/installation-types";

type Row = { key: string; itemCode: string; name: string; unit: string; quantity: string; unitCost: string; unitPrice: string };
type Stage = { key: string; name: string; items: Row[] };
type ItemField = "itemCode" | "name" | "unit" | "quantity" | "unitCost" | "unitPrice";
type Sums = { cost: number; price: number };   // بالهللات (أعداد صحيحة: جمع بلا كسور عائمة)

// مفاتيح الأسطر: ما يُرسم أول مرة مفتاحه موضعه (يتطابق في الخادم والمتصفح)، وما يُضاف بعدها عشوائي (في المتصفح وحده)
const k = () => crypto.randomUUID();
const emptyRow = (key = k()): Row => ({ key, itemCode: "", name: "", unit: INSTALLATION_UNITS[0], quantity: "1", unitCost: "", unitPrice: "" });
const emptyStage = (key = k()): Stage => ({ key, name: "", items: [emptyRow(`${key}-0`)] });
const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
const sar = (cents: number) => <><bdi dir="ltr" className="tabular-nums">{money(riyals(cents))}</bdi> ⃁</>;
const sumRows = (rows: Row[]): Sums => rows.reduce((t, r) => ({ cost: t.cost + lineCents(num(r.quantity), num(r.unitCost)), price: t.price + lineCents(num(r.quantity), num(r.unitPrice)) }), { cost: 0, price: 0 });
const profitTone = (cents: number) => (cents < 0 ? "text-red-700" : "text-emerald-600");

const FIELD_LABEL: Record<ItemField, string> = { itemCode: "رمز الصنف", name: "الصنف", unit: "الوحدة", quantity: "الكمية", unitCost: "سعر التكلفة", unitPrice: "سعر البيع" };
// أعمدة البند على الشاشة العريضة: الرمز، الصنف، الوحدة، الكمية، [سعر التكلفة]، سعر البيع، الإجمالي، الحذف.
// من lg فقط: دون ذلك لا تتسع الأعمدة، فيُعرض البند بطاقة (6 أعمدة: الاسم، ثم الرمز والوحدة، ثم الكمية والأسعار)
const COLS = {
  costs: "lg:grid-cols-[6rem_minmax(9rem,1fr)_5.5rem_5.5rem_7rem_7rem_7.5rem_2.75rem]",
  price: "lg:grid-cols-[6rem_minmax(9rem,1fr)_5.5rem_5.5rem_7rem_7.5rem_2.75rem]",
};
// بلا أسهم الزيادة في حقول الأرقام (تزاحم الرقم في الأعمدة الضيقة)
const cell = cn(fieldClassName, "min-h-11 lg:text-sm [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none");
const numCell = cn(cell, "px-2.5 tabular-nums lg:px-3");
const atLg = "lg:col-span-1 lg:row-start-auto";

/**
 * منشئ التركيبة: بياناتها (الوقفات والنوع والاسم والمورد)، ثم مراحل تُضاف وتُرتَّب، وفي كل مرحلة بنود بأعمدة الفاتورة وسعر البيع.
 * كل مرحلة تعرض تكلفتها وبيعها وربحها مع الكتابة، والمجاميع الكلية والربح الصافي في شريط ثابت أسفل الشاشة مع زر الحفظ.
 * الحساب بالهللات كما في القاعدة (lineCents)، فما يُعرض هنا يطابق ما يُحفظ.
 * readOnly: لمن يرى المكتبة ولا يديرها. showCosts=false: سعر البيع وحده (التكلفة لا تصل من الخادم أصلاً).
 */
export function InstallationBuilder({ initial, units = [], suppliers = [], readOnly = false, canDelete = false, showCosts = true }: {
  initial?: Installation; units?: string[]; suppliers?: string[]; readOnly?: boolean; canDelete?: boolean; showCosts?: boolean;
}) {
  const router = useRouter();
  const [stops, setStops] = useState(String(initial?.stops ?? 7));
  const [type, setType] = useState(initial?.type ?? INSTALLATION_TYPES[1]);
  // الاسم يتبع الوقفات والنوع حتى يعدّله المستخدم بنفسه
  const [name, setName] = useState(initial?.name ?? suggestedName(7, INSTALLATION_TYPES[1]));
  const [nameEdited, setNameEdited] = useState(!!initial);
  const [supplier, setSupplier] = useState(initial?.supplierName ?? "");
  const [stages, setStages] = useState<Stage[]>(() => initial?.stages.length
    ? initial.stages.map((s, si) => ({ key: `s${si}`, name: s.name, items: s.items.map((i, ii) => ({ key: `s${si}-${ii}`, itemCode: i.itemCode ?? "", name: i.name, unit: i.unit,
        quantity: String(i.quantity), unitCost: i.unitCost === null ? "" : String(i.unitCost), unitPrice: String(i.unitPrice) })) }))
    : [emptyStage("s0")]);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<Set<string>>(new Set());
  const focusRow = useRef<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const types = useMemo(() => [...new Set([...INSTALLATION_TYPES, type])], [type]);
  const unitOptions = useMemo(() => [...new Set([...INSTALLATION_UNITS, ...units])], [units]);
  const totals = stages.map((s) => sumRows(s.items));
  const grand = totals.reduce((a, b) => ({ cost: a.cost + b.cost, price: a.price + b.price }), { cost: 0, price: 0 });
  const profit = grand.price - grand.cost;
  const margin = grand.price > 0 ? Math.round((profit / grand.price) * 1000) / 10 : null;
  const itemCount = stages.reduce((n, s) => n + s.items.length, 0);
  const cols = showCosts ? COLS.costs : COLS.price;

  // تحذير قبل مغادرة الصفحة وفيها تعديلات لم تُحفظ
  const snapshot = JSON.stringify({ stops, type, name, supplier, stages: stages.map((s) => [s.name, s.items.map((r) => [r.itemCode, r.name, r.unit, r.quantity, r.unitCost, r.unitPrice])]) });
  const [saved, setSaved] = useState(snapshot);
  const dirty = !readOnly && snapshot !== saved;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // بند جديد: التركيز على أول حقل فيه بعد رسمه
  useEffect(() => {
    if (!focusRow.current) return;
    root.current?.querySelector<HTMLInputElement>(`[data-row="${focusRow.current}"] input`)?.focus();
    focusRow.current = null;
  });

  // أي تعديل يُخفي رسالة الخطأ (تعود عند الحفظ التالي إن بقي خطأ)، ويزيل علامة الحقل المعدَّل وحده
  function touch(key: string) {
    setError(null);
    if (invalid.has(key)) setInvalid((s) => { const n = new Set(s); n.delete(key); return n; });
  }
  function setStopsAndName(v: string) {
    setStops(v);
    if (!nameEdited && Number(v) > 0) setName(suggestedName(Number(v), type));
  }
  const updStage = (si: number, f: (s: Stage) => Stage) => setStages((all) => all.map((s, i) => (i === si ? f(s) : s)));
  const updRow = (si: number, ri: number, field: ItemField, v: string) => {
    touch(`s${si}.i${ri}.${field}`);
    updStage(si, (s) => ({ ...s, items: s.items.map((r, i) => (i === ri ? { ...r, [field]: v } : r)) }));
  };
  function addRow(si: number) {
    const row = emptyRow();
    updStage(si, (s) => ({ ...s, items: [...s.items, row] }));
    focusRow.current = row.key;
  }
  function moveStage(si: number, d: -1 | 1) {
    setStages((all) => { const n = [...all]; [n[si], n[si + d]] = [n[si + d], n[si]]; return n; });
  }
  // حقول البند تحمل موضعها (data-si/ri/f)، فمعالج واحد لكل حدث بدل دالة لكل حقل
  const at = (el: HTMLInputElement) => ({ si: Number(el.dataset.si), ri: Number(el.dataset.ri), f: el.dataset.f as ItemField });
  function onCell(e: ChangeEvent<HTMLInputElement>) {
    const { si, ri, f } = at(e.currentTarget);
    updRow(si, ri, f, e.target.value);
  }
  // Enter داخل بنود المرحلة لا يرسل النموذج: في آخر بند يضيف بنداً جديداً
  function onCellKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const { si, ri } = at(e.currentTarget);
    if (ri === stages[si].items.length - 1) addRow(si);
  }

  async function save() {
    setError(null);
    const payload = {
      name, type, stops: num(stops),
      // بلا رؤية التكلفة لا يصل المورد من الخادم، والعرض للقراءة فقط فلا حفظ
      supplierName: supplier,
      stages: stages.map((s) => ({ name: s.name, items: s.items.map((r) => ({ itemCode: r.itemCode, name: r.name, unit: r.unit,
        quantity: num(r.quantity), unitCost: num(r.unitCost), unitPrice: num(r.unitPrice) })) })),
    };
    const parsed = installationSchema.safeParse(payload);
    if (!parsed.success) {
      const keys = new Set<string>();
      for (const iss of parsed.error.issues) {
        const [a, si, b, ri, f] = iss.path;
        keys.add(a !== "stages" ? String(a) : si === undefined ? "s.stages" : b === "items" && ri !== undefined ? `s${si}.i${ri}.${f}` : `s${si}.${String(b)}`);
      }
      setInvalid(keys);
      const first = parsed.error.issues[0], [a, si, b, ri] = first.path;
      const where = a === "stages" && si !== undefined ? `المرحلة ${Number(si) + 1}${b === "items" && ri !== undefined ? `، البند ${Number(ri) + 1}` : ""}: ` : "";
      setError(where + first.message);
      root.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
      return;
    }
    setBusy("save");
    try {
      const res = await fetch(initial ? `/api/installations/${initial.id}` : "/api/installations", {
        method: initial ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.issues?.[0]?.message ?? j.error ?? "تعذّر حفظ التركيبة");
      setSaved(snapshot);
      toast.success(initial ? "حُفظت التركيبة" : "أُضيفت التركيبة إلى المكتبة");
      router.push("/catalog/installations");
      router.refresh();
    } catch (x) { setError((x as Error).message); setBusy(null); }
  }

  async function remove() {
    if (!initial || !confirm(`حذف «${initial.name}» بكل مراحلها وبنودها نهائياً؟`)) return;
    setBusy("delete");
    try {
      const res = await fetch(`/api/installations/${initial.id}`, { method: "DELETE" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر حذف التركيبة");
      setSaved(snapshot);
      toast.success("حُذفت التركيبة");
      router.push("/catalog/installations");
      router.refresh();
    } catch (x) { toast.error((x as Error).message); setBusy(null); }
  }

  const off = readOnly || !!busy;
  return (
    <div ref={root} className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Link href="/catalog/installations" className="-ms-1 mb-1 inline-flex min-h-9 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline">
            <ChevronRight aria-hidden="true" className="size-4" />مكتبة التركيبات
          </Link>
          <h1 className="type-large-title">{initial ? initial.name : "تركيبة جديدة"}</h1>
        </div>
        {canDelete && initial && (
          <Button type="button" variant="ghost" className="rounded-full text-red-700 hover:bg-red-50 hover:text-red-800" disabled={!!busy} onClick={() => void remove()}>
            {busy === "delete" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Trash2 data-icon="inline-start" />}حذف التركيبة
          </Button>
        )}
      </header>

      {/* بيانات التركيبة */}
      <section aria-labelledby="inst-h" className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 sm:p-6">
        <h2 id="inst-h" className="mb-4 text-base font-bold">بيانات التركيبة</h2>
        {/* الوقفات والنوع والاسم في صف، والمورد معها على الشاشة العريضة وفي صف وحده دونها */}
        <div className={cn("grid gap-4 sm:grid-cols-[8rem_auto_1fr] sm:items-end", showCosts && "lg:grid-cols-[8rem_auto_1fr_15rem]")}>
          <div>
            <label htmlFor="inst-stops" className="mb-1.5 block text-sm font-medium">عدد الوقفات</label>
            <input id="inst-stops" type="number" inputMode="numeric" min={2} max={100} dir="ltr" disabled={off} aria-invalid={invalid.has("stops") || undefined}
              className={cn(fieldClassName, "text-center tabular-nums")} value={stops} onChange={(e) => { touch("stops"); setStopsAndName(e.target.value); }} />
          </div>
          <div>
            <span id="inst-type-l" className="mb-1.5 block text-sm font-medium">النوع</span>
            <SegmentedControl label="النوع" value={type} options={types.map((t) => ({ value: t, label: t }))} className={off ? "pointer-events-none opacity-60" : "min-h-11"}
              onChange={(t) => { setType(t); if (!nameEdited && Number(stops) > 0) setName(suggestedName(Number(stops), t)); }} />
          </div>
          <div>
            <label htmlFor="inst-name" className="mb-1.5 block text-sm font-medium">اسم التركيبة</label>
            <input id="inst-name" disabled={off} aria-invalid={invalid.has("name") || undefined} className={fieldClassName} value={name}
              onChange={(e) => { touch("name"); setName(e.target.value); setNameEdited(true); }} />
          </div>
          {/* المورد: كتابة حرة أو اختيار من الموردين المستعملين (بيانات شراء: لمن يرى التكلفة فقط) */}
          {showCosts && (
            <div className="sm:col-span-3 lg:col-span-1">
              <label htmlFor="inst-supplier" className="mb-1.5 block text-sm font-medium">المورد <span className="font-normal text-muted-foreground">(اختياري)</span></label>
              <input id="inst-supplier" list="inst-suppliers" autoComplete="off" disabled={off} aria-invalid={invalid.has("supplierName") || undefined} className={fieldClassName}
                placeholder="اسم المورد" value={supplier} onChange={(e) => { touch("supplierName"); setSupplier(e.target.value); }} />
              <datalist id="inst-suppliers">{suppliers.map((x) => <option key={x} value={x} />)}</datalist>
            </div>
          )}
        </div>
      </section>

      {/* المراحل */}
      <section aria-labelledby="stages-h" className="space-y-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="stages-h" className="text-lg font-bold">المراحل <span className="font-medium tabular-nums text-muted-foreground">({stages.length})</span></h2>
          <span className="text-sm text-muted-foreground"><span className="tabular-nums">{itemCount}</span> بند</span>
        </div>
        {invalid.has("s.stages") && <p role="alert" className="text-sm text-red-700">أضف مرحلة واحدة على الأقل</p>}

        {stages.map((s, si) => {
          const t = totals[si];
          return (
            <article key={s.key} aria-label={`المرحلة ${si + 1}`} className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
              <div className="flex flex-wrap items-center gap-3 border-b border-border/50 bg-slate-50/60 px-4 py-3 sm:px-5">
                <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-900 text-sm font-bold text-white tabular-nums">{si + 1}</span>
                <input aria-label={`اسم المرحلة ${si + 1}`} placeholder="اسم المرحلة، مثل: التأسيس والسكك" disabled={off} aria-invalid={invalid.has(`s${si}.name`) || undefined}
                  className={cn(fieldClassName, "min-w-0 flex-1 basis-56 font-semibold")} value={s.name}
                  onChange={(e) => { touch(`s${si}.name`); updStage(si, (x) => ({ ...x, name: e.target.value })); }} />
                {!readOnly && (
                  <div className="flex items-center">
                    <Button type="button" variant="ghost" size="icon-lg" className="size-11 rounded-full" aria-label={`نقل المرحلة ${si + 1} للأعلى`} disabled={off || si === 0} onClick={() => moveStage(si, -1)}><ArrowUp /></Button>
                    <Button type="button" variant="ghost" size="icon-lg" className="size-11 rounded-full" aria-label={`نقل المرحلة ${si + 1} للأسفل`} disabled={off || si === stages.length - 1} onClick={() => moveStage(si, 1)}><ArrowDown /></Button>
                    <Button type="button" variant="ghost" size="icon-lg" className="size-11 rounded-full text-red-700 hover:bg-red-50 hover:text-red-800" aria-label={`حذف المرحلة ${si + 1}`} disabled={off || stages.length === 1}
                      onClick={() => { if (s.items.every((r) => !r.name.trim()) || confirm(`حذف المرحلة ${si + 1}${s.name ? ` «${s.name}»` : ""} وبنودها؟`)) setStages((all) => all.filter((_, i) => i !== si)); }}><Trash2 /></Button>
                  </div>
                )}
                {/* ملخص المرحلة: التكلفة والبيع والربح (أو البيع وحده) */}
                <dl aria-label={`ملخص المرحلة ${si + 1}`} className="flex w-full flex-wrap gap-x-5 gap-y-1 text-sm">
                  {showCosts && <div className="flex items-baseline gap-1.5"><dt className="text-muted-foreground">التكلفة</dt><dd className="font-semibold text-slate-700">{sar(t.cost)}</dd></div>}
                  <div className="flex items-baseline gap-1.5"><dt className="text-muted-foreground">البيع</dt><dd className="font-bold text-slate-900">{sar(t.price)}</dd></div>
                  {showCosts && <div className="flex items-baseline gap-1.5"><dt className="text-muted-foreground">الربح</dt><dd className={cn("font-bold", profitTone(t.price - t.cost))}>{sar(t.price - t.cost)}</dd></div>}
                </dl>
              </div>

              <div className="px-4 py-3 sm:px-5">
                {/* رؤوس الأعمدة على الشاشة العريضة؛ وفي بطاقة البند لكل حقل عنوانه */}
                <div aria-hidden="true" className={cn("hidden gap-2 px-1 pb-2 text-xs font-medium text-muted-foreground lg:grid", cols)}>
                  <span>رمز الصنف</span><span>الصنف</span><span>الوحدة</span><span>الكمية</span>{showCosts && <span>سعر التكلفة</span>}<span>سعر البيع</span><span>الإجمالي</span><span />
                </div>
                <ul className="space-y-3 lg:space-y-2">
                  {s.items.map((r, ri) => {
                    const id = (f: ItemField) => `s${si}-i${ri}-${f}`;
                    const inv = (f: ItemField) => invalid.has(`s${si}.i${ri}.${f}`) || undefined;
                    const lbl = (f: ItemField) => <label htmlFor={id(f)} className="mb-1 block text-xs font-medium text-muted-foreground lg:sr-only">{FIELD_LABEL[f]}</label>;
                    const field = (f: ItemField) => ({ id: id(f), disabled: off, "aria-invalid": inv(f), value: r[f], "data-si": si, "data-ri": ri, "data-f": f });
                    const money3 = showCosts ? "col-span-2" : "col-span-3";   // على الجوال: الكمية والأسعار في صف واحد
                    const lineCost = lineCents(num(r.quantity), num(r.unitCost)), linePrice = lineCents(num(r.quantity), num(r.unitPrice));
                    return (
                      <li key={r.key} data-row={r.key} className={cn("grid grid-cols-6 gap-2 rounded-2xl border border-border/50 p-3 lg:items-center lg:rounded-none lg:border-0 lg:p-0", cols)}>
                        <div className={cn("col-span-3", atLg)}>{lbl("itemCode")}
                          <input {...field("itemCode")} onChange={onCell} onKeyDown={onCellKey} placeholder="اختياري" className={cn(cell, "font-mono placeholder:font-sans")} />
                        </div>
                        <div className={cn("col-span-6 row-start-1", atLg)}>{lbl("name")}
                          <input {...field("name")} onChange={onCell} onKeyDown={onCellKey} placeholder="سكة مونتفرو ايطالي 9 ملم" className={cell} />
                        </div>
                        <div className={cn("col-span-3", atLg)}>{lbl("unit")}
                          <input {...field("unit")} onChange={onCell} onKeyDown={onCellKey} list="inst-units" className={cell} />
                        </div>
                        <div className={cn(money3, atLg)}>{lbl("quantity")}
                          <input {...field("quantity")} onChange={onCell} onKeyDown={onCellKey} type="number" inputMode="decimal" min={0} step="any" dir="ltr" className={numCell} />
                        </div>
                        {showCosts && (
                          <div className={cn("col-span-2", atLg)}>{lbl("unitCost")}
                            <input {...field("unitCost")} onChange={onCell} onKeyDown={onCellKey} type="number" inputMode="decimal" min={0} step="any" dir="ltr" placeholder="0.00" className={numCell} />
                          </div>
                        )}
                        <div className={cn(money3, atLg)}>{lbl("unitPrice")}
                          <input {...field("unitPrice")} onChange={onCell} onKeyDown={onCellKey} type="number" inputMode="decimal" min={0} step="any" dir="ltr" placeholder="0.00" className={numCell} />
                        </div>
                        <div className="col-span-6 flex items-center justify-between gap-2 border-t border-border/40 pt-2 lg:contents">
                          {/* إجمالي البند: البيع، وتحته التكلفة خافتة لمن يراها */}
                          <div className="text-sm lg:px-1" aria-label={`إجمالي البند ${ri + 1}`}>
                            <p className="font-semibold text-slate-900"><span className="me-1 text-xs font-normal text-muted-foreground lg:hidden">الإجمالي</span>{sar(linePrice)}</p>
                            {showCosts && <p className="text-xs text-muted-foreground">التكلفة {sar(lineCost)}</p>}
                          </div>
                          {!readOnly && (
                            <Button type="button" variant="ghost" size="icon-lg" className="size-11 rounded-full text-muted-foreground hover:text-red-700" aria-label={`حذف البند ${ri + 1}`} disabled={off || s.items.length === 1}
                              onClick={() => updStage(si, (x) => ({ ...x, items: x.items.filter((_, i) => i !== ri) }))}><X /></Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
                {!readOnly && (
                  <Button type="button" variant="ghost" className="mt-2 rounded-full text-primary hover:bg-primary/5 hover:text-primary" disabled={off} onClick={() => addRow(si)}>
                    <Plus data-icon="inline-start" />إضافة بند
                  </Button>
                )}
              </div>
            </article>
          );
        })}

        {!readOnly && (
          <button type="button" disabled={off} onClick={() => setStages((all) => [...all, emptyStage()])}
            className="press-feedback flex min-h-14 w-full items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-border/70 text-base font-semibold text-muted-foreground transition-colors outline-none hover:border-primary/40 hover:bg-primary/5 hover:text-primary focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-50">
            <Plus aria-hidden="true" className="size-5" />إضافة مرحلة
          </button>
        )}
      </section>
      <datalist id="inst-units">{unitOptions.map((u) => <option key={u} value={u} />)}</datalist>

      {/* المجاميع الكلية والحفظ: شريط زجاجي ملتصق بأسفل الشاشة (فوق شريط التنقل على الجوال) */}
      <div className="sticky bottom-[var(--app-nav-clearance,0px)] z-10 rounded-2xl glass-surface shadow-sm ring-1 ring-black/5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-5">
          {/* على الجوال: الأرقام الثلاثة صغيرة في صف واحد والحفظ تحتها (الشريط يلاحق التمرير، فيبقى قصيراً) */}
          <dl aria-live="polite" aria-label={`المجاميع · ${stages.length} مراحل · ${itemCount} بند`}
            className={cn("grid w-full items-center gap-2 sm:flex sm:w-auto sm:flex-wrap sm:gap-x-6 sm:gap-y-2", showCosts ? "grid-cols-3" : "grid-cols-1")}>
            {showCosts && (
              <div><dt className="text-xs text-muted-foreground">إجمالي التكلفة</dt><dd className="text-sm font-semibold text-slate-700 sm:text-lg">{sar(grand.cost)}</dd></div>
            )}
            <div><dt className="text-xs text-muted-foreground">إجمالي البيع</dt><dd className="text-sm font-bold text-slate-900 sm:text-lg">{sar(grand.price)}</dd></div>
            {showCosts && (
              <div className={cn("rounded-xl px-2 py-1 ring-1 sm:px-3 sm:py-1.5", profit < 0 ? "bg-red-50 ring-red-200/70" : "bg-emerald-50 ring-emerald-200/70")}>
                <dt className={cn("text-xs font-medium", profit < 0 ? "text-red-700" : "text-emerald-700")}>صافي الربح{margin !== null && <span className="ms-1 hidden tabular-nums sm:inline">· هامش {margin}%</span>}</dt>
                <dd className={cn("text-sm font-bold sm:text-2xl", profitTone(profit))}>{sar(profit)}</dd>
              </div>
            )}
          </dl>
          {error && <p role="alert" className="min-w-0 flex-1 basis-48 text-sm text-red-700">{error}</p>}
          {!readOnly && (
            <Button type="button" size="action" className="w-full sm:ms-auto sm:w-auto" disabled={!!busy} onClick={() => void save()}>
              {busy === "save" && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy === "save" ? "جارٍ الحفظ…" : "حفظ التركيبة"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
