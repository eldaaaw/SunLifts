"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "cn";
import {
  BadgeCheck, CircleAlert, Download, FileSpreadsheet, FileText, FileUp, Loader2, Pencil, Plus, ReceiptText, Trash2, Upload,
} from "lucide-react";
import { Button } from "./ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger,
  Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { SearchBar } from "./ui/search-bar";
import { fieldClassName } from "./ui/field";
import { DatePicker } from "./date-picker";
import { Suggest } from "./suggest";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { VAT_RATE, calcVat, latinDigits, normalizeVat, parseAmount, vatError } from "@/lib/vat";
import { invoicesPhrase, type ImportReport, type PurchaseFilter, type PurchaseInvoice, type PurchaseTotals, type Supplier } from "@/lib/purchase-types";

/* ---------------- أدوات ---------------- */
const card = "rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6";
const label = "mb-1.5 block text-sm font-semibold text-foreground";
const Riyal = () => <span className="text-[0.75em] font-medium text-slate-400">⃁</span>;
const Amount = ({ n, className }: { n: number; className?: string }) => (
  <span className={cn("whitespace-nowrap tabular-nums", className)}><bdi dir="ltr">{money(n)}</bdi> <Riyal /></span>
);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const qs = (f: PurchaseFilter) => new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();

/** فترات جاهزة: الإقرار الضريبي ربع سنوي، فالربع الحالي والسابق في المقدمة */
function presets(today: string): { key: string; label: string; from?: string; to?: string }[] {
  const [y, m] = today.split("-").map(Number);
  const q = Math.floor((m - 1) / 3);
  const month = (yy: number, mm: number) => ({ from: iso(new Date(Date.UTC(yy, mm - 1, 1))), to: iso(new Date(Date.UTC(yy, mm, 0))) });
  const quarter = (yy: number, qq: number) => ({ from: iso(new Date(Date.UTC(yy, qq * 3, 1))), to: iso(new Date(Date.UTC(yy, qq * 3 + 3, 0))) });
  const pq = q === 0 ? quarter(y - 1, 3) : quarter(y, q - 1);
  return [
    { key: "month", label: "هذا الشهر", ...month(y, m) },
    { key: "pmonth", label: "الشهر الماضي", ...(m === 1 ? month(y - 1, 12) : month(y, m - 1)) },
    { key: "quarter", label: "هذا الربع", ...quarter(y, q) },
    { key: "pquarter", label: "الربع الماضي", ...pq },
    { key: "year", label: `سنة ${y}`, from: `${y}-01-01`, to: `${y}-12-31` },
    { key: "all", label: "الكل" },
  ];
}

/* ---------------- الصفحة ---------------- */
export type PurchasePerms = { create: boolean; edit: boolean; delete: boolean; export: boolean };

export function TaxInvoices({ perms, invoices, totals, truncated, suppliers, filter, today }: {
  perms: PurchasePerms; invoices: PurchaseInvoice[]; totals: PurchaseTotals; truncated: boolean; suppliers: Supplier[]; filter: PurchaseFilter; today: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(filter.q ?? "");
  const [editing, setEditing] = useState<PurchaseInvoice | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const ranges = useMemo(() => presets(today), [today]);
  const canOpen = perms.edit || perms.delete;
  const activeRange = ranges.find((r) => (r.from ?? "") === (filter.from ?? "") && (r.to ?? "") === (filter.to ?? ""))?.key;

  const go = (next: PurchaseFilter) => start(() => router.replace(`${pathname}${qs(next) ? `?${qs(next)}` : ""}`, { scroll: false }));
  // البحث بعد توقف الكتابة
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => { if ((filter.q ?? "") !== q.trim()) go({ ...filter, q: q.trim() || undefined }); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const exportHref = (format: string) => `/api/tax-invoices/export?${qs({ ...filter })}${qs(filter) ? "&" : ""}format=${format}`;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-primary">المالية</p>
          <h1 className="type-large-title text-slate-900">الفواتير الضريبية</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">فواتير المشتريات والمصروفات من الموردين: أدخل المبلغ قبل الضريبة، فتُحسب ضريبة القيمة المضافة ({VAT_RATE}%) والإجمالي تلقائياً.</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {perms.create && <>
            <Button type="button" onClick={() => setEditing("new")} className="h-11 flex-1 rounded-xl px-4 text-sm font-semibold sm:flex-none">
              <Plus data-icon="inline-start" />فاتورة جديدة
            </Button>
            <Button type="button" variant="outline" onClick={() => setImporting(true)} className="h-11 rounded-xl px-4 text-sm">
              <Upload data-icon="inline-start" />استيراد
            </Button>
          </>}
          {perms.export && <DropdownMenu dir="rtl">
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="h-11 rounded-xl px-4 text-sm"><Download data-icon="inline-start" />تصدير</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-52">
              <DropdownMenuItem asChild><a href={exportHref("xlsx")} download><FileSpreadsheet />ملف Excel</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a href={exportHref("pdf")} download onClick={() => toast.info("جارٍ تجهيز ملف PDF…")}><FileText />تقرير PDF</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a href={exportHref("csv")} download><FileSpreadsheet />ملف CSV</a></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </header>

      {/* المرشحات: فترة جاهزة أو تاريخان، وبحث */}
      <section aria-label="تصفية الفواتير" className={cn(card, "space-y-4")}>
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="الفترة">
          {ranges.map((r) => (
            <button key={r.key} type="button" aria-pressed={activeRange === r.key} onClick={() => go({ q: filter.q, from: r.from, to: r.to })}
              className={cn("press-feedback h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium transition-colors",
                activeRange === r.key ? "border-primary/30 bg-primary/10 text-primary" : "border-border bg-white text-foreground hover:bg-muted")}>
              {r.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_2fr]">
          <div><label htmlFor="ti-from" className="mb-1 block text-xs font-medium text-muted-foreground">من تاريخ</label>
            <DatePicker id="ti-from" value={filter.from ?? ""} onChange={(v) => go({ ...filter, from: v || undefined })} placeholder="البداية" /></div>
          <div><label htmlFor="ti-to" className="mb-1 block text-xs font-medium text-muted-foreground">إلى تاريخ</label>
            <DatePicker id="ti-to" value={filter.to ?? ""} onChange={(v) => go({ ...filter, to: v || undefined })} placeholder="النهاية" /></div>
          <div className="col-span-2 flex items-end sm:col-span-1"><SearchBar value={q} onChange={setQ} label="بحث في الفواتير" placeholder="رقم الفاتورة أو المورد أو رقمه الضريبي" pending={pending} /></div>
        </div>
      </section>

      {/* المجاميع للفترة المختارة */}
      <section aria-label="المجاميع" className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-live="polite">
        {[
          ["عدد الفواتير", <span key="c" className="tabular-nums">{totals.count}</span>],
          ["المبلغ قبل الضريبة", <Amount key="s" n={totals.subtotal} />],
          [`ضريبة المدخلات (${VAT_RATE}%)`, <Amount key="v" n={totals.vat} className="text-primary" />],
          ["الإجمالي شامل الضريبة", <Amount key="t" n={totals.total} />],
        ].map(([l, v]) => (
          <div key={l as string} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium text-muted-foreground">{l}</p>
            <p className="mt-2 text-lg font-bold sm:text-2xl">{v}</p>
          </div>
        ))}
      </section>

      <section aria-label="الفواتير" className={cn(card, "p-0 sm:p-0", pending && "opacity-60 transition-opacity")}>
        {invoices.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
            <ReceiptText aria-hidden="true" className="size-12 text-slate-200" strokeWidth={1.5} />
            <p className="text-sm text-slate-500">{filter.from || filter.to || filter.q ? "لا توجد فواتير ضمن هذه المرشحات" : "لا توجد فواتير مسجلة بعد. أضف فاتورة أو استورد ملف Excel."}</p>
          </div>
        ) : (
          <>
            {/* الشاشة الواسعة: جدول */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
                  <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:text-start [&>th]:font-medium">
                    <th scope="col">التاريخ</th><th scope="col">رقم الفاتورة</th><th scope="col">المورد</th>
                    <th scope="col" className="!text-end">قبل الضريبة</th><th scope="col" className="!text-end">الضريبة</th><th scope="col" className="!text-end">الإجمالي</th>
                    <th scope="col"><span className="sr-only">تعديل</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invoices.map((i) => (
                    <tr key={i.id} className={cn("transition-colors hover:bg-slate-50/80 [&>td]:px-4 [&>td]:py-3", canOpen && "cursor-pointer")} onClick={() => canOpen && setEditing(i)}>
                      <td className="whitespace-nowrap text-slate-500"><bdi dir="ltr" className="tabular-nums">{slashDate(i.invoiceDate)}</bdi></td>
                      <td className="whitespace-nowrap font-medium"><bdi dir="ltr">{i.invoiceNumber}</bdi></td>
                      <td className="max-w-72">
                        <p className="truncate font-semibold text-slate-900">{i.supplierName}</p>
                        <p className="text-xs text-slate-500"><bdi dir="ltr" className="font-mono tabular-nums">{i.supplierVat}</bdi></p>
                      </td>
                      <td className="text-end"><Amount n={i.subtotal} /></td>
                      <td className="text-end text-primary"><Amount n={i.vatAmount} /></td>
                      <td className="text-end font-semibold"><Amount n={i.total} /></td>
                      <td className="text-end">
                        {canOpen && <button type="button" aria-label={`تعديل الفاتورة ${i.invoiceNumber}`} onClick={(e) => { e.stopPropagation(); setEditing(i); }}
                          className="press-feedback inline-flex size-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                          <Pencil aria-hidden="true" className="size-4" />
                        </button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 text-sm font-semibold">
                  <tr className="[&>td]:px-4 [&>td]:py-3">
                    <td colSpan={3}>المجموع ({invoicesPhrase(totals.count)})</td>
                    <td className="text-end"><Amount n={totals.subtotal} /></td><td className="text-end text-primary"><Amount n={totals.vat} /></td><td className="text-end"><Amount n={totals.total} /></td><td />
                  </tr>
                </tfoot>
              </table>
            </div>
            {/* الجوال: بطاقات */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {invoices.map((i) => (
                <li key={i.id}>
                  <button type="button" disabled={!canOpen} onClick={() => setEditing(i)} className="flex w-full items-start gap-3 px-4 py-3.5 text-start active:bg-slate-50 disabled:active:bg-transparent">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{i.supplierName}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        <bdi dir="ltr">{i.invoiceNumber}</bdi> · <bdi dir="ltr" className="tabular-nums">{slashDate(i.invoiceDate)}</bdi>
                      </span>
                    </span>
                    <span className="shrink-0 text-end">
                      <Amount n={i.total} className="block text-sm font-bold" />
                      <span className="mt-0.5 block text-xs text-primary">ضريبة <Amount n={i.vatAmount} /></span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {truncated && <p className="border-t border-slate-100 px-4 py-3 text-center text-xs text-muted-foreground">تظهر أحدث 2000 فاتورة. ضيّق الفترة لعرض الباقي، والتصدير يشمل كل الفواتير ضمن المرشحات.</p>}
          </>
        )}
      </section>

      {editing && <InvoiceDialog perms={perms} invoice={editing === "new" ? null : editing} suppliers={suppliers} today={today}
        onClose={() => setEditing(null)} onSaved={() => { setEditing(null); router.refresh(); }} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} onDone={() => router.refresh()} />}
    </div>
  );
}

/* ---------------- نموذج الفاتورة ---------------- */
function InvoiceDialog({ perms, invoice, suppliers, today, onClose, onSaved }: {
  perms: PurchasePerms; invoice: PurchaseInvoice | null; suppliers: Supplier[]; today: string; onClose: () => void; onSaved: () => void;
}) {
  const [date, setDate] = useState(invoice?.invoiceDate ?? today);
  const [number, setNumber] = useState(invoice?.invoiceNumber ?? "");
  const [name, setName] = useState(invoice?.supplierName ?? "");
  const [vat, setVat] = useState(invoice?.supplierVat ?? "");
  const [subtotal, setSubtotal] = useState(invoice ? invoice.subtotal.toFixed(2) : "");
  const [notes, setNotes] = useState(invoice?.notes ?? "");
  const [touched, setTouched] = useState(false);       // بعد محاولة الحفظ: تظهر أخطاء كل الحقول
  const [vatTouched, setVatTouched] = useState(false); // بعد مغادرة حقل الرقم الضريبي
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // من يملك الحذف دون التعديل: يرى الفاتورة للقراءة ويحذفها فقط
  const readOnly = !!invoice && !perms.edit;
  const locked = busy || readOnly;

  const vatDigits = normalizeVat(vat);
  const vatErr = vatError(vat);
  const showVatErr = !!vatErr && (touched || vatTouched || vatDigits.length >= 15);
  const known = suppliers.find((s) => s.vatNumber === vatDigits) ?? null;
  const amount = parseAmount(subtotal);
  const t = Number.isFinite(amount) && amount >= 0 ? calcVat(amount) : null;
  const ready = !!date && !!number.trim() && !!name.trim() && !vatErr && !!t;

  // رقم ضريبي لمورد مسجّل يملأ اسمه (إن كان الاسم فارغاً)
  function changeVat(raw: string) {
    // الأرقام العربية تُحوَّل فوراً (الرقم الضريبي يُعرض ويُحفظ بأرقام لاتينية)
    const v = latinDigits(raw);
    setVat(v);
    const d = normalizeVat(v);
    const s = suppliers.find((x) => x.vatNumber === d);
    if (s && !name.trim()) setName(s.name);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!ready || busy) return;
    setBusy(true); setErr(null);
    try {
      const res = await fetch(invoice ? `/api/tax-invoices/${invoice.id}` : "/api/tax-invoices", {
        method: invoice ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceDate: date, invoiceNumber: number, supplierName: name, supplierVat: vatDigits, subtotal: amount, notes }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر حفظ الفاتورة");
      toast.success(invoice ? "حُفظت التعديلات" : "سُجّلت الفاتورة");
      onSaved();
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  async function remove() {
    if (!invoice) return;
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/tax-invoices/${invoice.id}`, { method: "DELETE" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر حذف الفاتورة");
      toast.success("حُذفت الفاتورة");
      onSaved();
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[92dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-lg" closeDisabled={busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">{readOnly ? "الفاتورة الضريبية" : invoice ? "تعديل الفاتورة الضريبية" : "فاتورة ضريبية جديدة"}</DialogTitle>
          <DialogDescription>فاتورة مشتريات أو مصروفات من مورد مسجّل في ضريبة القيمة المضافة.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit} noValidate>
          <DialogBody className="flex flex-col gap-5 px-6 pb-2">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pi-date" className={label}>تاريخ الفاتورة</label>
                <DatePicker id="pi-date" value={date} onChange={setDate} disabled={locked} />
              </div>
              <div>
                <label htmlFor="pi-num" className={label}>رقم الفاتورة</label>
                <input id="pi-num" dir="ltr" autoComplete="off" maxLength={60} disabled={locked} className={fieldClassName}
                  aria-invalid={touched && !number.trim()} value={number} onChange={(e) => setNumber(latinDigits(e.target.value))} />
              </div>
            </div>

            {/* المورد: البحث بالاسم يملأ الرقم الضريبي، والرقم الضريبي لمورد مسجّل يملأ الاسم */}
            <div>
              <label htmlFor="pi-sup" className={label}>اسم المورد</label>
              <Suggest items={suppliers} query={name} texts={(s) => [s.name, s.vatNumber]} keyOf={(s) => s.id} autoFirst exact={(s) => s.name}
                onPick={(s) => { setName(s.name); setVat(s.vatNumber); }}
                renderItem={(s) => (
                  <span className="flex w-full items-center justify-between gap-3">
                    <span className="truncate">{s.name}</span>
                    <bdi dir="ltr" className="shrink-0 font-mono text-xs text-muted-foreground">{s.vatNumber}</bdi>
                  </span>
                )}>
                {(bind) => (
                  <input id="pi-sup" autoComplete="off" maxLength={200} disabled={locked} placeholder="ابحث في الموردين أو اكتب اسماً جديداً"
                    className={fieldClassName} aria-invalid={touched && !name.trim()}
                    {...bind({ onChange: async (e) => { setName((e.target as HTMLInputElement).value); } })} value={name} />
                )}
              </Suggest>
            </div>
            <div>
              <label htmlFor="pi-vat" className={label}>الرقم الضريبي للمورد</label>
              <div className="relative">
                <input id="pi-vat" dir="ltr" inputMode="numeric" autoComplete="off" maxLength={20} disabled={locked} placeholder="3XXXXXXXXXXXXX3"
                  className={cn(fieldClassName, "pr-14 font-mono tracking-wider", !vatErr && "border-emerald-500/60")}
                  aria-invalid={showVatErr} aria-describedby="pi-vat-msg" value={vat}
                  onChange={(e) => changeVat(e.target.value)} onBlur={() => vatDigits && setVatTouched(true)} />
                {/* الحقل يُكتب من اليسار (أرقام)، فالعدّاد في طرفه الأيمن */}
                <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs tabular-nums text-muted-foreground">
                  {vatErr ? `${vatDigits.length}/15` : <BadgeCheck className="size-5 text-emerald-600" />}
                </span>
              </div>
              <p id="pi-vat-msg" className={cn("mt-1.5 flex items-center gap-1.5 text-xs", showVatErr ? "text-red-600" : !vatErr ? "text-emerald-700" : "text-muted-foreground")} aria-live="polite">
                {showVatErr ? <><CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />{vatErr}</>
                  : !vatErr ? (known
                    ? (name.trim() && name.trim() !== known.name ? <>مورد مسجّل باسم «{known.name}»، وسيُحدَّث اسمه إلى «{name.trim()}»</> : <>مورد مسجّل{known.invoices > 0 ? ` · ${invoicesPhrase(known.invoices)} سابقة` : ""}</>)
                    : <>صيغة صحيحة · مورد جديد سيُضاف إلى قائمة الموردين</>)
                  : "15 رقماً يبدأ بـ 3 وينتهي بـ 3 (صيغة هيئة الزكاة والضريبة والجمارك)"}
              </p>
            </div>

            {/* المبلغ قبل الضريبة فقط؛ الضريبة والإجمالي يُحسبان فوراً */}
            <div className="rounded-2xl bg-slate-50 p-4">
              <label htmlFor="pi-sub" className={label}>المبلغ قبل الضريبة</label>
              <div className="relative">
                <input id="pi-sub" dir="ltr" inputMode="decimal" autoComplete="off" disabled={locked} placeholder="0.00"
                  className={cn(fieldClassName, "pr-10 text-lg font-semibold tabular-nums")} aria-invalid={touched && !t} value={subtotal}
                  onChange={(e) => setSubtotal(latinDigits(e.target.value).replace(/٫/g, "."))} />
                <span aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground">⃁</span>
              </div>
              {touched && !t && <p className="mt-1.5 text-xs text-red-600">اكتب المبلغ بالأرقام (مثل 1250.50)</p>}
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm" aria-live="polite">
                <div><dt className="text-xs text-muted-foreground">ضريبة القيمة المضافة ({VAT_RATE}%)</dt><dd className="mt-0.5 font-semibold text-primary"><Amount n={t?.vat ?? 0} /></dd></div>
                <div><dt className="text-xs text-muted-foreground">الإجمالي شامل الضريبة</dt><dd className="mt-0.5 text-base font-bold"><Amount n={t?.total ?? 0} /></dd></div>
              </dl>
            </div>

            <div>
              <label htmlFor="pi-notes" className={label}>ملاحظات <span className="font-normal text-muted-foreground">(اختياري)</span></label>
              <textarea id="pi-notes" rows={2} maxLength={500} disabled={locked} className={cn(fieldClassName, "py-2.5")} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="flex flex-col gap-2 px-6 pt-4 pb-6">
            {!readOnly && <Button type="submit" disabled={busy || (touched && !ready)} className="h-11 w-full rounded-xl text-base font-semibold">
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{invoice ? "حفظ التعديلات" : "حفظ الفاتورة"}
            </Button>}
            {invoice && perms.delete && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="ghost" disabled={busy} className="h-10 w-full rounded-xl text-sm text-red-600 hover:bg-red-50 hover:text-red-700">
                    <Trash2 data-icon="inline-start" />حذف الفاتورة
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
                  <AlertDialogTitle className="text-lg font-bold">حذف الفاتورة؟</AlertDialogTitle>
                  <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">
                    الفاتورة رقم <bdi dir="ltr">{invoice.invoiceNumber}</bdi> من «{invoice.supplierName}» بإجمالي {money(invoice.total)} ⃁. لا يمكن التراجع.
                  </AlertDialogDescription>
                  <div className="flex flex-col gap-2">
                    <AlertDialogAction asChild>
                      <Button type="button" variant="destructive" className="h-11 w-full rounded-xl text-base font-bold" onClick={() => void remove()}>حذف</Button>
                    </AlertDialogAction>
                    <AlertDialogCancel asChild>
                      <Button type="button" variant="secondary" className="h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button>
                    </AlertDialogCancel>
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

/* ---------------- الاستيراد ---------------- */
function ImportDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState<"preview" | "commit" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function send(f: File, mode: "preview" | "commit") {
    setBusy(mode); setErr(null);
    try {
      const fd = new FormData(); fd.set("file", f); fd.set("mode", mode);
      const res = await fetch("/api/tax-invoices/import", { method: "POST", body: fd });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر قراءة الملف");
      setReport(j as ImportReport);
      if (mode === "commit") {
        toast.success(`استُوردت ${invoicesPhrase((j as ImportReport).imported)}`);
        onDone();
      }
    } catch (x) { setErr((x as Error).message); } finally { setBusy(null); }
  }
  function choose(f?: File) {
    if (!f) return;
    setFile(f); setReport(null);
    void send(f, "preview");
  }
  const done = !!report && report.imported > 0;

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[92dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-2xl" closeDisabled={!!busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">استيراد فواتير ضريبية</DialogTitle>
          <DialogDescription>من ملف Excel (xlsx) أو CSV. تُعرض النتيجة أولاً للمراجعة، ولا يُحفظ شيء قبل التأكيد.</DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4 px-6 pb-6">
          <ol className="list-inside list-decimal space-y-1 text-sm text-slate-600">
            <li>نزّل القالب واملأ صفاً لكل فاتورة (أو استخدم ملفاً بالعناوين نفسها).</li>
            <li>الأعمدة المطلوبة: التاريخ، رقم الفاتورة، اسم المورد، الرقم الضريبي، والمبلغ قبل الضريبة (أو الإجمالي فقط).</li>
            <li>الفاتورة المسجّلة مسبقاً للمورد نفسه تُتخطّى تلقائياً.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" className="h-11 rounded-xl"><a href="/api/tax-invoices/template" download><FileSpreadsheet data-icon="inline-start" />تنزيل القالب</a></Button>
            <Button type="button" disabled={!!busy} onClick={() => input.current?.click()} className="h-11 rounded-xl">
              {busy === "preview" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <FileUp data-icon="inline-start" />}
              {file ? "اختيار ملف آخر" : "اختيار الملف"}
            </Button>
            <input ref={input} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" tabIndex={-1} aria-hidden="true"
              onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          {file && <p className="text-sm text-muted-foreground">الملف: <bdi>{file.name}</bdi></p>}
          {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{err}</p>}

          {report && (report.missingColumns.length > 0 ? (
            <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">أعمدة ناقصة في الملف: {report.missingColumns.join("، ")}. استخدم القالب أو سمِّ الأعمدة بالعناوين نفسها.</p>
          ) : (
            <div className="space-y-4" aria-live="polite">
              <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                {[["صفوف الملف", report.total], [done ? "استُوردت" : "جاهزة للاستيراد", done ? report.imported : report.valid], ["مكررة (تُتخطّى)", report.duplicates.length], ["بها خطأ", report.errors.length]].map(([l, v]) => (
                  <div key={l as string} className="rounded-2xl bg-slate-50 p-3"><dt className="text-xs text-muted-foreground">{l}</dt><dd className="mt-1 text-xl font-bold tabular-nums">{v}</dd></div>
                ))}
              </dl>
              {report.newSuppliers.length > 0 && <p className="text-sm text-slate-600">موردون جدد سيُضافون ({report.newSuppliers.length}): {report.newSuppliers.slice(0, 8).join("، ")}{report.newSuppliers.length > 8 ? "…" : ""}</p>}
              {report.errors.length > 0 && (
                <details className="rounded-2xl border border-red-100 bg-red-50/50 p-3 text-sm" open={report.valid === 0}>
                  <summary className="cursor-pointer font-semibold text-red-700">صفوف بها خطأ ولن تُستورد ({report.errors.length})</summary>
                  <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-red-800">
                    {report.errors.slice(0, 100).map((e) => <li key={e.row}>الصف <bdi dir="ltr">{e.row}</bdi>: {e.message}</li>)}
                  </ul>
                </details>
              )}
              {report.duplicates.length > 0 && (
                <details className="rounded-2xl border border-slate-200 p-3 text-sm">
                  <summary className="cursor-pointer font-semibold text-slate-700">مكررة ومسجّلة مسبقاً ({report.duplicates.length})</summary>
                  <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-slate-600">
                    {report.duplicates.slice(0, 100).map((d) => <li key={d.row}>الصف <bdi dir="ltr">{d.row}</bdi>: <bdi dir="ltr">{d.number}</bdi> · {d.supplier}</li>)}
                  </ul>
                </details>
              )}
              {!done && report.preview.length > 0 && (
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500"><tr className="[&>th]:px-3 [&>th]:py-2 [&>th]:text-start [&>th]:font-medium [&>th]:whitespace-nowrap">
                      <th>التاريخ</th><th>الرقم</th><th>المورد</th><th className="!text-end">قبل الضريبة</th><th className="!text-end">الضريبة</th><th className="!text-end">الإجمالي</th>
                    </tr></thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.preview.map((p) => (
                        <tr key={p.row} className="[&>td]:px-3 [&>td]:py-2 [&>td]:whitespace-nowrap">
                          <td><bdi dir="ltr">{slashDate(p.date)}</bdi></td><td><bdi dir="ltr">{p.number}</bdi></td>
                          <td className="max-w-48 truncate">{p.supplier}{p.newSupplier && <span className="ms-1.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] text-primary">جديد</span>}</td>
                          <td className="text-end tabular-nums" dir="ltr">{money(p.subtotal)}</td><td className="text-end tabular-nums" dir="ltr">{money(p.tax)}</td><td className="text-end font-semibold tabular-nums" dir="ltr">{money(p.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {report.valid > report.preview.length && <p className="border-t border-slate-100 px-3 py-2 text-center text-xs text-muted-foreground">أول {report.preview.length} من {report.valid}</p>}
                </div>
              )}
              {done ? (
                <Button type="button" onClick={onClose} className="h-11 w-full rounded-xl text-base font-semibold">تم</Button>
              ) : (
                <Button type="button" disabled={!!busy || report.valid === 0 || !file} onClick={() => file && void send(file, "commit")} className="h-11 w-full rounded-xl text-base font-semibold">
                  {busy === "commit" && <Loader2 data-icon="inline-start" className="animate-spin" />}
                  {report.valid === 0 ? "لا توجد فواتير صالحة للاستيراد" : `استيراد ${invoicesPhrase(report.valid)}`}
                </Button>
              )}
            </div>
          ))}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
