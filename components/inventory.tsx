"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Boxes, ChevronLeft, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { fmtDateTime } from "./archive-ui";
import { pmFetch } from "./pm-client";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { fieldClassName } from "./ui/field";
import { SearchBar } from "./ui/search-bar";
import { SegmentedControl } from "./ui/segmented-control";
import { searchItems } from "@/lib/arabic-search";
import { fmtQty, MOVEMENT_LABEL, type Part, type PartMovement } from "@/lib/dispatch-types";
import { money } from "@/lib/totals";

type View = "active" | "low" | "off";
const label = "mb-1.5 block text-sm font-semibold", errorBox = "rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800";

export function Inventory({ parts, canManage, canCost }: { parts: Part[]; canManage: boolean; canCost: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [view, setView] = useState<View>("active");
  const [edit, setEdit] = useState<Part | "new" | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const opened = parts.find((p) => p.id === openId) ?? null;
  const groups: Record<View, Part[]> = { active: parts.filter((p) => p.active), low: parts.filter((p) => p.low), off: parts.filter((p) => !p.active) };
  const rows = q.trim() ? searchItems(groups[view], q, (p) => [p.name, p.code, p.location], 500) : groups[view];
  const done = (m: string) => { toast.success(m); router.refresh(); };
  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-3xl font-bold">قطع الغيار</h1>
        {canManage && <Button size="action" onClick={() => setEdit("new")}><Plus data-icon="inline-start" />قطعة جديدة</Button>}
      </header>
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <SearchBar value={q} onChange={setQ} label="بحث في القطع" placeholder="اسم القطعة أو رمزها أو مكانها" />
        <SegmentedControl label="عرض القطع" value={view} onChange={setView} className="max-md:w-full max-md:[&>button]:flex-1"
          options={([["active", "المتداولة"], ["low", "تحتاج شراء"], ["off", "الموقوفة"]] as const).map(([value, t]) => ({ value, label: <>{t} <span className="tabular-nums opacity-60">{groups[value].length}</span></> }))} />
      </div>
      {!rows.length ? (
        <div className="flex flex-col items-center rounded-3xl bg-white px-4 py-10 text-center shadow-sm ring-1 ring-black/5">
          <Boxes aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="mt-3 font-semibold">{q ? "لا نتائج مطابقة" : view === "low" ? "كل القطع فوق حد التنبيه" : view === "off" ? "لا قطع موقوفة" : "لا قطع بعد"}</p>
          {!q && view === "active" && <p className="mt-1 text-sm text-muted-foreground">أضف القطعة ثم سجّل الكمية المستلمة منها.</p>}
        </div>
      ) : (
        <ul className="divide-y divide-border/40 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
          {rows.map((p) => (
            <li key={p.id}><button type="button" onClick={() => setOpenId(p.id)} className="flex w-full items-center gap-3 px-4 py-3.5 text-start transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none md:px-5">
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{p.name}</span>
                <span className="block text-sm text-muted-foreground"><bdi dir="ltr">{p.code}</bdi>{p.location && ` · ${p.location}`}{p.reserved > 0 && ` · محجوز ${fmtQty(p.reserved)}`}</span>
              </span>
              <span className="shrink-0 text-end"><span className={`block text-lg font-bold tabular-nums ${p.low ? "text-red-700" : ""}`}>{fmtQty(p.available)}</span><span className="block text-xs text-muted-foreground">{p.unit} متاح</span></span>
              <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/60" />
            </button></li>))}
        </ul>
      )}
      <Dialog open={opened !== null && edit === null} onOpenChange={(o) => { if (!o) setOpenId(null); }}>
        {opened && <PartDialog key={opened.id} part={opened} canManage={canManage} canCost={canCost} onEdit={() => setEdit(opened)} onDone={done} />}
      </Dialog>
      <Dialog open={edit !== null} onOpenChange={(o) => { if (!o) setEdit(null); }}>
        {edit && <PartForm key={edit === "new" ? "new" : edit.id} part={edit === "new" ? null : edit} canCost={canCost} onDone={(m) => { setEdit(null); done(m); }} />}
      </Dialog>
    </div>
  );
}

function PartDialog({ part: p, canManage, canCost, onEdit, onDone }: { part: Part; canManage: boolean; canCost: boolean; onEdit: () => void; onDone: (m: string) => void }) {
  const [rows, setRows] = useState<PartMovement[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [kind, setKind] = useState<"receipt" | "adjustment">("receipt");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const url = `/api/parts/${p.id}/movements`;
  // يُعاد التحميل كلما تغيّر رصيد القطعة
  useEffect(() => {
    let off = false;
    pmFetch<{ rows: PartMovement[] }>(url, "GET").then((j) => { if (!off) { setRows(j.rows); setFailed(false); } }, () => { if (!off) setFailed(true); });
    return () => { off = true; };
  }, [url, p.onHand]);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await pmFetch(url, "POST", { kind, quantity: Number(qty), note }); setQty(""); setNote(""); onDone("سُجّلت الحركة"); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <DialogContent dir="rtl" closeDisabled={busy} className="sm:max-w-xl">
      <DialogHeader><DialogTitle>{p.name}</DialogTitle><DialogDescription><bdi dir="ltr">{p.code}</bdi>{p.location && ` · ${p.location}`}{!p.active && " · موقوفة"}</DialogDescription></DialogHeader>
      <DialogBody className="-mx-1 space-y-5 px-1 pb-1">
        <dl className="grid grid-cols-3 gap-2 text-center">
          {([["الموجود", p.onHand], ["المحجوز", p.reserved], ["المتاح", p.available]] as const).map(([t, n]) => <div key={t} className="rounded-xl bg-secondary/40 px-2 py-3"><dt className="text-xs text-muted-foreground">{t}</dt><dd className={`text-xl font-bold tabular-nums ${t === "المتاح" && p.low ? "text-red-700" : ""}`}>{fmtQty(n)}</dd></div>)}
        </dl>
        <p className="text-sm text-muted-foreground">سعر البيع <bdi dir="ltr" className="tabular-nums">{money(p.unitPrice)}</bdi> ر.س لكل {p.unit}{canCost && p.unitCost != null && <> · التكلفة <bdi dir="ltr" className="tabular-nums">{money(p.unitCost)}</bdi> ر.س</>}{p.minStock > 0 && ` · حد التنبيه ${fmtQty(p.minStock)}`}</p>
        {canManage && (
          <form onSubmit={submit} className="space-y-3 rounded-2xl border border-border/60 p-4">
            <SegmentedControl label="نوع الحركة" value={kind} onChange={(k) => { setKind(k); setErr(null); }} options={[{ value: "receipt", label: "استلام كمية" }, { value: "adjustment", label: "تسوية جرد" }]} />
            <div><label htmlFor="mv-q" className={label}>{kind === "receipt" ? "الكمية المستلمة" : "الفرق (بالسالب للنقص)"}</label><input id="mv-q" type="number" inputMode={kind === "receipt" ? "decimal" : "text"} step="0.01" min={kind === "receipt" ? "0.01" : undefined} required dir="ltr" className={`${fieldClassName} text-end`} value={qty} onChange={(e) => setQty(e.target.value)} /></div>
            <div><label htmlFor="mv-n" className={label}>{kind === "receipt" ? "ملاحظة (اختياري)" : "سبب التسوية"}</label><input id="mv-n" maxLength={500} required={kind === "adjustment"} className={fieldClassName} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            {err && <p role="alert" className={errorBox}>{err}</p>}
            <Button type="submit" disabled={busy} className="w-full rounded-xl font-semibold">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}تسجيل الحركة</Button>
          </form>
        )}
        <section aria-labelledby="mv-h"><h3 id="mv-h" className="font-semibold">آخر الحركات</h3>
          {failed ? <p className="mt-2 text-sm text-red-700">تعذّر تحميل الحركات.</p> : !rows ? <p className="mt-2 text-sm text-muted-foreground">جارٍ التحميل…</p> : !rows.length ? <p className="mt-2 text-sm text-muted-foreground">لا حركات بعد.</p> : (
            <ul className="mt-1 divide-y divide-border/40 text-sm">{rows.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0"><p className="font-medium">{MOVEMENT_LABEL[m.kind]}{m.note && <span className="font-normal text-muted-foreground"> · {m.note}</span>}</p><p className="text-xs text-muted-foreground">{[m.by, fmtDateTime(m.at)].filter(Boolean).join(" · ")}</p></div>
                <bdi dir="ltr" className={`shrink-0 font-semibold tabular-nums ${m.quantity < 0 ? "text-red-700" : "text-green-700"}`}>{m.quantity > 0 ? "+" : ""}{fmtQty(m.quantity)}</bdi>
              </li>))}</ul>)}
        </section>
      </DialogBody>
      {canManage && <DialogFooter><Button type="button" variant="secondary" onClick={onEdit} disabled={busy} className="rounded-xl px-6 font-semibold">تعديل بيانات القطعة</Button></DialogFooter>}
    </DialogContent>
  );
}

function PartForm({ part: p, canCost, onDone }: { part: Part | null; canCost: boolean; onDone: (m: string) => void }) {
  const [v, setV] = useState({ code: p?.code ?? "", name: p?.name ?? "", unit: p?.unit ?? "قطعة", unitPrice: p ? String(p.unitPrice) : "", unitCost: p?.unitCost != null ? String(p.unitCost) : "", minStock: String(p?.minStock ?? 0), location: p?.location ?? "" });
  const [active, setActive] = useState(p?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((x) => ({ ...x, [k]: e.target.value }));
  const num = { type: "number", inputMode: "decimal", step: "0.01", min: "0" } as const;
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    const body = { ...v, unitPrice: Number(v.unitPrice), minStock: Number(v.minStock), active, unitCost: canCost ? (v.unitCost === "" ? null : Number(v.unitCost)) : undefined };
    try { await pmFetch(p ? `/api/parts/${p.id}` : "/api/parts", p ? "PATCH" : "POST", body); onDone(p ? "حُفظت القطعة" : "أُضيفت القطعة"); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <DialogContent dir="rtl" closeDisabled={busy} className="sm:max-w-lg">
      <DialogHeader><DialogTitle>{p ? "تعديل القطعة" : "قطعة غيار جديدة"}</DialogTitle><DialogDescription>{p ? "الكميات تتغيّر من حركات المخزون لا من هنا." : "بعد إضافتها سجّل الكمية المستلمة من بطاقتها."}</DialogDescription></DialogHeader>
      <form onSubmit={submit} className="contents">
        <DialogBody className="-mx-1 space-y-4 px-1">
          <div><label htmlFor="sp-n" className={label}>اسم القطعة</label><input id="sp-n" required maxLength={200} className={fieldClassName} value={v.name} onChange={set("name")} /></div>
          <div className="grid grid-cols-2 gap-4">
            <div><label htmlFor="sp-c" className={label}>الرمز</label><input id="sp-c" required maxLength={40} dir="ltr" className={`${fieldClassName} text-end`} value={v.code} onChange={set("code")} /></div>
            <div><label htmlFor="sp-u" className={label}>الوحدة</label><input id="sp-u" required maxLength={40} className={fieldClassName} value={v.unit} onChange={set("unit")} /></div>
            <div><label htmlFor="sp-p" className={label}>سعر البيع (ر.س)</label><input id="sp-p" required {...num} className={fieldClassName} value={v.unitPrice} onChange={set("unitPrice")} /></div>
            {canCost && <div><label htmlFor="sp-k" className={label}>التكلفة (اختياري)</label><input id="sp-k" {...num} className={fieldClassName} value={v.unitCost} onChange={set("unitCost")} /></div>}
            <div><label htmlFor="sp-m" className={label}>حد التنبيه</label><input id="sp-m" required {...num} className={fieldClassName} value={v.minStock} onChange={set("minStock")} /></div>
            <div><label htmlFor="sp-l" className={label}>المكان (اختياري)</label><input id="sp-l" maxLength={100} className={fieldClassName} value={v.location} onChange={set("location")} /></div>
          </div>
          {p && <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5 accent-primary" checked={active} onChange={(e) => setActive(e.target.checked)} />متداولة (الموقوفة لا تُحجز لبلاغات جديدة)</label>}
          {err && <p role="alert" className={errorBox}>{err}</p>}
        </DialogBody>
        <DialogFooter><Button type="submit" size="lg" disabled={busy} className="w-full rounded-xl px-6 text-base font-bold sm:w-auto">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{p ? "حفظ" : "إضافة القطعة"}</Button></DialogFooter>
      </form>
    </DialogContent>
  );
}
