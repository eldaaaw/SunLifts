"use client";
import { useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, ChevronRight, PackageOpen, Pencil, Plus, Trash, Wrench, X } from "lucide-react";
import { SearchBar } from "@/components/ui/search-bar";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { fieldClassName } from "@/components/ui/field";
import { ChoiceSelect } from "@/components/ui/choice-select";
import { btn, ui } from "./archive-ui";
import { OptionSelect } from "./option-select";
import { searchItems } from "@/lib/arabic-search";
import { UNIT_MAX_LEN, type Unit } from "@/lib/units-defaults";
import type { SupplierQuote } from "@/lib/catalog";

// usedIn: عدد عروض الأسعار التي فيها سطر من هذا البند (تتبع المكتبة)
type Item = { id: string; description: string; unit: string; unitPrice: number; unitCost: number | null; category: string; suppliers: SupplierQuote[]; usedIn: number };
const quotesCount = (n: number) => (n === 1 ? "عرض واحد" : n === 2 ? "عرضين" : n <= 10 ? `${n} عروض` : `${n} عرضاً`);
type Supplier = { id: string; name: string };
const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2 });
const numOrNull = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));
const short = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}…` : s);

/** أسعار الموردين للبند: بلا تسعير، أو سعر واحد، أو النطاق من الأقل إلى الأعلى (المرتبط بلا سعر لا يُحتسب) */
function SupplierPriceRange({ quotes }: { quotes: SupplierQuote[] }) {
  const prices = quotes.flatMap((q) => (q.price == null ? [] : [q.price]));
  if (prices.length === 0) return <span className="text-sm text-muted-foreground">لا يوجد تسعير</span>;
  const lo = Math.min(...prices), hi = Math.max(...prices);
  const amount = (n: number) => <><bdi dir="ltr" className="tabular-nums">{fmt(n)}</bdi> ⃁</>;
  const names = quotes.filter((q) => q.price != null).map((q) => `${q.supplierName}: ${fmt(q.price!)}`).join("\n");
  return (
    <span title={names} className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-sm font-medium whitespace-nowrap text-emerald-600">
      {prices.length === 1 || lo === hi ? amount(lo) : <>{amount(lo)} - {amount(hi)}</>}
    </span>
  );
}

/** شارة ربح الوحدة: أخضر للربح، أحمر للخسارة، رمادي إن لم تُحدَّد التكلفة */
function MarginBadge({ price, cost }: { price: number | null; cost: number | null }) {
  const base = "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold";
  if (price == null || cost == null) return <span className={`${base} bg-slate-100 text-slate-600`}>بلا تكلفة</span>;
  const profit = price - cost;
  const pct = price > 0 ? ` · ${((profit / price) * 100).toFixed(1)}%` : "";
  if (profit > 0) return <span className={`${base} bg-green-50 text-green-700`}>ربح <bdi dir="ltr" className="tabular-nums">{fmt(profit)}</bdi>{pct}</span>;
  if (profit < 0) return <span className={`${base} bg-red-50 text-red-700`}>خسارة <bdi dir="ltr" className="tabular-nums">{fmt(-profit)}</bdi>{pct}</span>;
  return <span className={`${base} bg-slate-100 text-slate-600`}>بلا ربح</span>;
}

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}
const Err = ({ m }: { m: string | null }) => (m ? <p role="alert" className="mt-2 text-sm text-red-700">{m}</p> : null);

/** إدارة مكتبة بنود عروض الأسعار: قائمة للقراءة، والإضافة والتعديل في نافذة. البند في العرض يُنسخ منها ويبقى قابلاً للتعديل فيه. */
/**
 * درجات الصلاحية: canAdd يُظهر «إضافة بند جديد»، وcanManage التعديل والحذف والوحدات،
 * وshowCosts سعر الشراء والربح وأسعار الموردين (رؤية التكلفة أو إدارة المكتبة؛ والخادم لا يرسلها لغيرهم أصلاً).
 */
export function CatalogManager({ items, units, suppliers = [], canAdd = false, canManage = false, showCosts = false, installations = false }: {
  items: Item[]; units: Unit[]; suppliers?: Supplier[]; canAdd?: boolean; canManage?: boolean; showCosts?: boolean; installations?: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Item | "new" | null>(null);
  const [deleting, setDeleting] = useState<Item | null>(null);
  const [notice, setNotice] = useState("");
  const cats = useMemo(() => [...new Set(items.map((i) => i.category).filter(Boolean))], [items]);
  const shown = useMemo(() => (q.trim() ? searchItems(items, q, (i) => [i.description, i.category], items.length) : items), [items, q]);
  // مجموعات حسب التصنيف، و«بدون تصنيف» أخيراً
  const groups = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const it of shown) m.set(it.category, [...(m.get(it.category) ?? []), it]);
    return [...m.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b, "ar")));
  }, [shown]);
  // قائمة الوحدات المعروضة: المحفوظة + ما أُضيف في هذه الجلسة قبل تحديث الصفحة
  const [extra, setExtra] = useState<string[]>([]);
  const unitNames = useMemo(() => [...new Set([...units.map((x) => x.name), ...extra])], [units, extra]);
  async function addUnit(name: string) {
    const r = await call("/api/units", "POST", { name });
    setExtra((e) => [...e, r.name]); router.refresh();
    return r.name as string;
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <a href="/quotes" className="-ms-1 mb-1 inline-flex min-h-9 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline">
            <ChevronRight aria-hidden="true" className="size-4" />عروض الأسعار
          </a>
          <h1 className="type-large-title">مكتبة بنود عروض الأسعار</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            بنود جاهزة بأسعارها تُضاف إلى عرض السعر بضغطة، ويبقى كل بند قابلاً للتعديل داخل العرض. تعديل المكتبة لا يغيّر العروض المحفوظة.
          </p>
        </div>
        {/* مكتبة التركيبات (تكاليف تركيب مصعد كامل): لمن يرى التكلفة فقط */}
        {installations && (
          <Link href="/catalog/installations" className="press-feedback inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-foreground shadow-sm ring-1 ring-black/5 hover:bg-secondary">
            <Wrench aria-hidden="true" className="size-4 text-muted-foreground" />مكتبة التركيبات<ChevronLeft aria-hidden="true" className="size-4 text-muted-foreground" />
          </Link>
        )}
      </header>

      {/* صف موحّد في كل القوائم: البحث ثم الإجراء الأساسي */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <SearchBar className="min-w-[12rem]" label="بحث في المكتبة" placeholder="ابحث في الوصف أو التصنيف" value={q} onChange={setQ} />
          {canAdd && <Button size="action" onClick={() => { setNotice(""); setEditing("new"); }}>
            <Plus data-icon="inline-start" />
            إضافة بند جديد
          </Button>}
        </div>
        <p className="px-1 text-sm text-muted-foreground" aria-live="polite">
          {notice ? <span className="font-medium text-green-700">{notice}</span> : `${shown.length} من ${items.length} بنداً`}
        </p>
      </div>

      {shown.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl bg-white px-4 py-12 text-center shadow-sm ring-1 ring-black/5">
          <PackageOpen aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="mt-3 font-semibold">{items.length === 0 ? "المكتبة فارغة" : "لا توجد بنود مطابقة"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{items.length === 0 ? (canAdd ? "أضف أول بند بزر «إضافة بند جديد»، أو احفظ بنداً من عرض سعر." : "لم تُضف بنود بعد.") : "جرّب كلمة أقصر."}</p>
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map(([cat, list]) => {
            const titled = groups.length > 1 || cat !== "";
            const headingId = `cat-${cat || "none"}`;
            return (
              <section key={cat || "none"} aria-labelledby={titled ? headingId : undefined} aria-label={titled ? undefined : "البنود"}>
                {titled && <h2 id={headingId} className="mb-2 px-4 text-sm font-medium text-muted-foreground">{cat || "بدون تصنيف"} <span className="tabular-nums">({list.length})</span></h2>}
                <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
                  {list.map((it) => <CatalogRow key={it.id} item={it} showCosts={showCosts}
                    actions={canManage ? { onEdit: () => { setNotice(""); setEditing(it); }, onDelete: () => { setNotice(""); setDeleting(it); } } : undefined} />)}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {canManage && <UnitsManager units={units} />}

      <ItemDialog
        item={editing}
        onClose={() => setEditing(null)}
        cats={cats}
        unitNames={unitNames}
        suppliers={suppliers}
        showCosts={showCosts}
        onAddUnit={addUnit}
        onSaved={(msg) => { setEditing(null); setNotice(msg); router.refresh(); }}
      />
      <DeleteDialog item={deleting} onClose={() => setDeleting(null)} onDeleted={() => { setDeleting(null); setNotice("تم حذف البند."); router.refresh(); }} />
    </div>
  );
}

function CatalogRow({ item: it, showCosts, actions }: { item: Item; showCosts: boolean; actions?: { onEdit: () => void; onDelete: () => void } }) {
  return (
    <li className="flex items-start gap-2 px-4 py-3.5 md:items-center">
      <div className="min-w-0 flex-1 md:flex md:items-center md:gap-6">
        <div className="min-w-0 md:flex-1">
          <p className="line-clamp-2 text-base font-semibold leading-snug" title={it.description}>{it.description}</p>
          <p className="mt-0.5 text-sm text-muted-foreground">الوحدة: {it.unit}{it.usedIn > 0 && <> · <span className="text-foreground/70">مستخدم في {quotesCount(it.usedIn)}</span></>}</p>
        </div>
        <dl className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm md:mt-0 md:flex-nowrap">
          <div className="md:w-28">
            <dt className="text-xs text-muted-foreground">سعر البيع</dt>
            <dd className="font-semibold"><bdi dir="ltr" className="tabular-nums">{fmt(it.unitPrice)}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span></dd>
          </div>
          {showCosts && <>
          <div className="md:w-28">
            <dt className="text-xs text-muted-foreground">سعر الشراء</dt>
            <dd>{it.unitCost == null ? <span className="text-muted-foreground">—</span> : <><bdi dir="ltr" className="tabular-nums">{fmt(it.unitCost)}</bdi> <span className="text-xs text-muted-foreground">⃁</span></>}</dd>
          </div>
          <div className="md:w-44">
            <dt className="sr-only">ربح الوحدة</dt>
            <dd><MarginBadge price={it.unitPrice} cost={it.unitCost} /></dd>
          </div>
          <div className="md:w-48">
            <dt className="text-xs text-muted-foreground">أسعار الموردين{it.suppliers.length > 1 && <span className="tabular-nums"> ({it.suppliers.length})</span>}</dt>
            <dd className="mt-0.5"><SupplierPriceRange quotes={it.suppliers} /></dd>
          </div>
          </>}
        </dl>
      </div>
      {actions && <div className="flex shrink-0 items-center">
        <Button type="button" variant="ghost" size="icon" className="size-11 rounded-full text-muted-foreground hover:text-foreground" aria-label={`تعديل «${short(it.description)}»`} onClick={actions.onEdit}>
          <Pencil className="size-[18px]" />
        </Button>
        <Button type="button" variant="ghost" size="icon" className="size-11 rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-700" aria-label={`حذف «${short(it.description)}»`} onClick={actions.onDelete}>
          <Trash className="size-[18px]" />
        </Button>
      </div>}
    </li>
  );
}

/** نافذة واحدة للإضافة والتعديل؛ item = "new" للإضافة */
function ItemDialog({ item, onClose, cats, unitNames, suppliers, showCosts, onAddUnit, onSaved }: {
  item: Item | "new" | null; onClose: () => void; cats: string[]; unitNames: string[]; suppliers: Supplier[]; showCosts: boolean;
  onAddUnit: (n: string) => Promise<string>; onSaved: (msg: string) => void;
}) {
  const isNew = item === "new";
  return (
    <Dialog open={item !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] rounded-3xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">{isNew ? "إضافة بند جديد" : "تعديل البند"}</DialogTitle>
          <DialogDescription>{isNew ? "يظهر البند في المكتبة ليُضاف إلى عروض الأسعار." : "التعديل لا يغيّر العروض المحفوظة."}</DialogDescription>
        </DialogHeader>
        {item !== null && <ItemForm key={isNew ? "new" : item.id} item={isNew ? null : item} cats={cats} unitNames={unitNames} suppliers={suppliers} showCosts={showCosts} onAddUnit={onAddUnit} onSaved={onSaved} />}
      </DialogContent>
    </Dialog>
  );
}

// صف عرض سعر مورد في نافذة البند (النصوص كما كُتبت، وتُحوَّل عند الحفظ)
type QuoteRow = { key: number; supplierId: string; price: string; notes: string };
const quoteRows = (q: SupplierQuote[]) => q.map((x, i): QuoteRow => ({ key: i, supplierId: x.supplierId, price: x.price == null ? "" : String(x.price), notes: x.notes }));
const quotesOf = (rows: QuoteRow[]) => rows.filter((r) => r.supplierId).map((r) => ({ supplierId: r.supplierId, price: numOrNull(r.price), notes: r.notes.trim() }));

function ItemForm({ item, cats, unitNames, suppliers, showCosts, onAddUnit, onSaved }: {
  item: Item | null; cats: string[]; unitNames: string[]; suppliers: Supplier[]; showCosts: boolean; onAddUnit: (n: string) => Promise<string>; onSaved: (msg: string) => void;
}) {
  const [d, setD] = useState(item?.description ?? "");
  const [u, setU] = useState(item?.unit ?? "مقطوعية");
  const [p, setP] = useState(item ? String(item.unitPrice) : "");
  const [k, setK] = useState(item?.unitCost == null ? "" : String(item.unitCost));
  const [c, setC] = useState(item?.category ?? "");
  const [rows, setRows] = useState<QuoteRow[]>(() => quoteRows(item?.suppliers ?? []));
  const [nextKey, setNextKey] = useState(() => rows.length);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const quotesChanged = JSON.stringify(quotesOf(rows)) !== JSON.stringify(quotesOf(quoteRows(item?.suppliers ?? [])));
  const dirty = !item || d !== item.description || u !== item.unit || Number(p) !== item.unitPrice || numOrNull(k) !== item.unitCost || c !== item.category || quotesChanged;
  const setRow = (key: number, patch: Partial<QuoteRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const used = new Set(rows.map((r) => r.supplierId).filter(Boolean));

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    if (rows.some((r) => !r.supplierId)) { setErr("اختر المورد لكل عرض سعر، أو احذف الصف الفارغ."); setBusy(false); return; }
    const body = { description: d, unit: u, unitPrice: Number(p), unitCost: numOrNull(k), category: c, suppliers: quotesOf(rows) };
    try {
      if (item) await call(`/api/catalog/${item.id}`, "PATCH", body);
      else await call("/api/catalog", "POST", body);
      onSaved(item ? "تم حفظ التعديلات." : "تمت إضافة البند.");
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  const label = "mb-1.5 block text-sm font-medium";
  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4">
      <DialogBody className="-mx-1 space-y-4 px-1 pb-1">
        <div>
          <label className={label} htmlFor="item-description">وصف البند</label>
          <textarea id="item-description" required rows={3} maxLength={3000} className={`${fieldClassName} resize-y py-2.5 leading-relaxed`} value={d} onChange={(e) => setD(e.target.value)} placeholder="مثال: زيت مكينة" />
        </div>
        <div>
          <label className={label} htmlFor="item-unit">الوحدة</label>
          <OptionSelect id="item-unit" value={u} options={unitNames} onChange={setU} onAdd={onAddUnit} addLabel="وحدة جديدة…" selectClassName={fieldClassName} />
        </div>
        {/* بلا رؤية التكلفة: سعر البيع وحده (سعر الشراء والربح وأسعار الموردين مخفية، والخادم يتجاهلها) */}
        <div className={showCosts ? "grid grid-cols-2 gap-3" : ""}>
          <div>
            <label className={label} htmlFor="item-price">سعر البيع</label>
            <input id="item-price" required type="number" min={0} step="0.01" inputMode="decimal" dir="ltr" className={`${fieldClassName} text-right tabular-nums`} value={p} onChange={(e) => setP(e.target.value)} placeholder="0.00" />
          </div>
          {showCosts && <div>
            <label className={label} htmlFor="item-cost">سعر الشراء <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
            <input id="item-cost" type="number" min={0} step="0.01" inputMode="decimal" dir="ltr" className={`${fieldClassName} text-right tabular-nums`} value={k} onChange={(e) => setK(e.target.value)} placeholder="0.00" />
          </div>}
        </div>
        {showCosts && <div className="flex items-center justify-between gap-3 rounded-xl bg-secondary/60 px-3.5 py-2.5" aria-live="polite">
          <span className="text-sm text-muted-foreground">ربح الوحدة</span>
          <MarginBadge price={numOrNull(p)} cost={numOrNull(k)} />
        </div>}
        <div>
          <label className={label} htmlFor="item-category">التصنيف <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
          <input id="item-category" list="cat-options" maxLength={60} className={fieldClassName} value={c} onChange={(e) => setC(e.target.value)} placeholder="مثال: زيوت وشحوم" />
          <datalist id="cat-options">{cats.map((x) => <option key={x} value={x} />)}</datalist>
        </div>

        {/* عروض أسعار الموردين: لكل مورد سعره وملاحظته؛ المكتبة تعرض النطاق من الأقل إلى الأعلى */}
        {showCosts && (
        <fieldset className="space-y-3 border-t border-border/50 pt-4">
          <legend className="sr-only">عروض أسعار الموردين</legend>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold" aria-hidden="true">عروض أسعار الموردين <span className="text-xs font-normal text-muted-foreground">(داخلي)</span></p>
            {rows.length > 0 && <SupplierPriceRange quotes={quotesOf(rows).map((q) => ({ ...q, supplierName: "" }))} />}
          </div>
          {rows.map((r, i) => (
            <div key={r.key} className="space-y-2 rounded-xl bg-secondary/50 p-3">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <label htmlFor={`sq-s-${r.key}`} className="sr-only">المورد {i + 1}</label>
                  <ChoiceSelect id={`sq-s-${r.key}`} value={r.supplierId} placeholder="اختر المورد" onValueChange={(v) => setRow(r.key, { supplierId: v })}
                    options={suppliers.filter((s) => s.id === r.supplierId || !used.has(s.id)).map((s) => ({ value: s.id, label: s.name }))} />
                </div>
                <button type="button" aria-label={`إزالة عرض المورد ${i + 1}`} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                  className="press-feedback flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><X className="size-4" /></button>
              </div>
              <div className="grid grid-cols-[8.5rem_1fr] gap-2">
                <div className="relative">
                  <label htmlFor={`sq-p-${r.key}`} className="sr-only">سعر المورد {i + 1}</label>
                  <input id={`sq-p-${r.key}`} required type="number" min={0} step="0.01" inputMode="decimal" dir="ltr" placeholder="السعر"
                    className={`${fieldClassName} pe-8 text-right tabular-nums`} value={r.price} onChange={(e) => setRow(r.key, { price: e.target.value })} />
                  <span aria-hidden="true" className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">⃁</span>
                </div>
                <div>
                  <label htmlFor={`sq-n-${r.key}`} className="sr-only">ملاحظات المورد {i + 1}</label>
                  <input id={`sq-n-${r.key}`} maxLength={300} placeholder="ملاحظات (مدة التوريد، الضمان…)" className={fieldClassName}
                    value={r.notes} onChange={(e) => setRow(r.key, { notes: e.target.value })} />
                </div>
              </div>
            </div>
          ))}
          {suppliers.length === 0 ? (
            <p className="rounded-xl bg-secondary/50 px-3.5 py-3 text-sm text-muted-foreground">لا يوجد موردون بعد. أضفهم من صفحة «الجهات الخارجية».</p>
          ) : (
            <button type="button" disabled={used.size >= suppliers.length && rows.every((r) => r.supplierId)}
              onClick={() => { setRows((rs) => [...rs, { key: nextKey, supplierId: "", price: "", notes: "" }]); setNextKey((n) => n + 1); }}
              className="press-feedback inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-primary hover:bg-primary/5 disabled:opacity-40">
              <Plus className="size-4" />إضافة عرض سعر مورد
            </button>
          )}
        </fieldset>
        )}
        <Err m={err} />
      </DialogBody>
      <DialogFooter className="sm:flex-col">
        <Button type="submit" size="lg" disabled={busy || !dirty} className="min-h-11 w-full rounded-xl text-base font-bold">
          {busy ? "جارٍ الحفظ…" : item ? "حفظ التعديلات" : "إضافة البند"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** تأكيد الحذف داخل الصفحة بدل نافذة المتصفح */
function DeleteDialog({ item, onClose, onDeleted }: { item: Item | null; onClose: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function del() {
    if (!item) return;
    setBusy(true); setErr(null);
    try { await call(`/api/catalog/${item.id}`, "DELETE"); onDeleted(); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <AlertDialog open={item !== null} onOpenChange={(o) => { if (!o && !busy) { setErr(null); onClose(); } }}>
      <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
        <AlertDialogTitle className="text-lg font-bold">حذف البند؟</AlertDialogTitle>
        <AlertDialogDescription className="text-sm text-muted-foreground">
          «{item ? short(item.description) : ""}» سيُحذف من المكتبة. العروض المحفوظة لا تتأثر
          {item && item.usedIn > 0 ? <>؛ يُفك ربطها بالمكتبة فقط (مستخدم في {quotesCount(item.usedIn)}).</> : "."}
        </AlertDialogDescription>
        <Err m={err} />
        <div className="flex flex-col gap-2">
          <Button type="button" variant="destructive" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700" onClick={() => void del()}>
            {busy ? "جارٍ الحذف…" : "حذف"}
          </Button>
          <AlertDialogCancel asChild>
            <Button type="button" variant="secondary" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button>
          </AlertDialogCancel>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** إدارة وحدات القياس: إضافة، إعادة تسمية، حذف. الحذف من القائمة فقط؛ البنود والعروض المحفوظة تحتفظ بنص وحدتها. */
function UnitsManager({ units }: { units: Unit[] }) {
  const router = useRouter();
  const [name, setName] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function add(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await call("/api/units", "POST", { name }); setName(""); router.refresh(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <details className={`${ui.card} p-4`}>
      <summary className="cursor-pointer font-semibold">وحدات القياس ({units.length})</summary>
      <p className="mt-2 text-xs text-[var(--brand-muted)]">تظهر في قائمة «الوحدة» في عرض السعر وهذه المكتبة. إعادة التسمية تحدّث بنود المكتبة فقط، والحذف لا يغيّر العروض المحفوظة.</p>
      <form onSubmit={add} className="mt-3 flex flex-wrap items-end gap-2">
        <div><label className={ui.label} htmlFor="nu">وحدة جديدة</label><input id="nu" required maxLength={UNIT_MAX_LEN} className={ui.field} value={name} onChange={(e) => setName(e.target.value)} /></div>
        <button type="submit" disabled={busy} className={btn.primary}>إضافة</button>
      </form>
      <Err m={err} />
      <ul className="mt-3 flex flex-wrap gap-2">{units.map((u) => <UnitChip key={u.id} unit={u} />)}</ul>
    </details>
  );
}
function UnitChip({ unit }: { unit: Unit }) {
  const router = useRouter();
  const [v, setV] = useState(unit.name); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function save() { setBusy(true); setErr(null); try { await call(`/api/units/${unit.id}`, "PATCH", { name: v }); router.refresh(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }
  async function del() {
    if (!window.confirm(`حذف الوحدة «${unit.name}» من القائمة؟ البنود والعروض المحفوظة لا تتأثر.`)) return;
    setBusy(true); try { await call(`/api/units/${unit.id}`, "DELETE"); router.refresh(); } catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <li className="flex flex-col gap-1">
      <span className="flex items-center gap-1 rounded-md border border-[var(--brand-border)] bg-card p-1">
        <input aria-label={`اسم الوحدة ${unit.name}`} maxLength={UNIT_MAX_LEN} className="h-8 w-24 rounded border px-2 text-sm" value={v} onChange={(e) => setV(e.target.value)} />
        <button type="button" disabled={busy || v.trim() === unit.name} className={btn.secondary} onClick={save}>حفظ</button>
        <button type="button" disabled={busy} className={btn.danger} aria-label={`حذف الوحدة ${unit.name}`} onClick={del}>حذف</button>
      </span>
      {err && <span role="alert" className="text-xs text-red-700">{err}</span>}
    </li>
  );
}
