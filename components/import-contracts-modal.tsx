"use client";

import { useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { IMPORT_COLUMNS, IMPORT_MAX_BYTES, importTemplateCsv } from "@/lib/contract-import-format";
import type { ImportSummary } from "@/lib/contract-import";

/* استيراد العقود القديمة من CSV على خطوتين: اختيار الملف يعرض معاينة من الخادم (ما سيُستورد وما سيُنشأ والأخطاء
   برقم السطر) دون حفظ، ثم «استيراد» يحفظ كل شيء في معاملة واحدة. */

/** العدد مع المعدود: عقد واحد، عقدان، 3 عقود، 11 عقداً */
const count = (n: number, [one, two, few, many]: [string, string, string, string]) =>
  n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`;
const contractsN = (n: number) => count(n, ["عقد واحد", "عقدان", "عقود", "عقداً"]);
const newClientsN = (n: number) => count(n, ["عميل جديد", "عميلان جديدان", "عملاء جدد", "عميلاً جديداً"]);
const newAgentsN = (n: number) => count(n, ["مندوب جديد", "مندوبان جديدان", "مناديب جدد", "مندوباً جديداً"]);

type Phase = "idle" | "checking" | "ready" | "importing";

export function ImportContractsModal({ open: openProp, onOpenChange, trigger = true }: { open?: boolean; onOpenChange?: (open: boolean) => void; trigger?: boolean } = {}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  // يُفتح بزره، أو من خارجه (قائمة «المزيد» على الجوال) بلا زر: trigger={false} مع open وonOpenChange
  const [innerOpen, setInnerOpen] = useState(false);
  const open = openProp ?? innerOpen;
  const setOpen = onOpenChange ?? setInnerOpen;
  const [phase, setPhase] = useState<Phase>("idle");
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const busy = phase === "checking" || phase === "importing";

  function reset() { setPhase("idle"); setFile(null); setSummary(null); setError(null); if (input.current) input.current.value = ""; }

  async function send(f: File, mode: "preview" | "commit"): Promise<ImportSummary> {
    const body = new FormData();
    body.set("file", f); body.set("mode", mode);
    const res = await fetch("/api/contracts/import", { method: "POST", body });
    const j = await res.json().catch(() => ({}));
    if (!res.ok && !("errors" in j)) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
    return j as ImportSummary;
  }

  async function choose(f: File | undefined) {
    if (!f) return;
    setError(null); setSummary(null); setFile(f);
    if (!/\.csv$/i.test(f.name) && f.type !== "text/csv") { setPhase("idle"); setError("اختر ملفاً بصيغة CSV. من Excel: ملف ← حفظ باسم ← CSV UTF-8."); return; }
    if (f.size > IMPORT_MAX_BYTES) { setPhase("idle"); setError("الملف أكبر من 2 ميجابايت. قسّمه إلى ملفات أصغر."); return; }
    setPhase("checking");
    try { setSummary(await send(f, "preview")); setPhase("ready"); }
    catch (x) { setError((x as Error).message); setPhase("idle"); }
  }

  async function commit() {
    if (!file) return;
    setPhase("importing"); setError(null);
    try {
      const s = await send(file, "commit");
      if (s.imported === 0) { setSummary(s); setPhase("ready"); if (!s.errors.length) setError("لم يُستورد شيء: كل العقود موجودة مسبقاً."); return; }
      const created = [s.newClients.length && newClientsN(s.newClients.length), s.newAgents.length && newAgentsN(s.newAgents.length)].filter(Boolean);
      toast.success(`تم استيراد ${contractsN(s.imported)}`, {
        description: [created.length ? `أُنشئ ${created.join(" و")}.` : "كل العملاء والمناديب موجودون مسبقاً.", s.skipped.length ? `تُخطّي ${contractsN(s.skipped.length)} لوجود رقمه مسبقاً.` : "",
          s.elevatorReview?.length ? `${contractsN(s.elevatorReview.length)} تحتاج اختيار مصاعدها (${s.elevatorReview.map((x) => x.serial).join("، ")}).` : ""].filter(Boolean).join(" "),
        duration: 6000,
      });
      setOpen(false); reset(); router.refresh();
    } catch (x) { setError((x as Error).message); setPhase("ready"); }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([importTemplateCsv()], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "نموذج-استيراد-العقود.csv" });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const onDrop = (e: DragEvent) => { e.preventDefault(); setOver(false); if (!busy) void choose(e.dataTransfer.files[0]); };
  const blocked = !summary || summary.errors.length > 0 || summary.missing.length > 0 || summary.imported === 0;

  return (
    <Dialog open={open} onOpenChange={(next) => { if (busy) return; setOpen(next); if (!next) reset(); }}>
      {trigger && (
        <DialogTrigger asChild>
          <Button variant="secondary" size="action"><Upload data-icon="inline-start" />استيراد</Button>
        </DialogTrigger>
      )}
      <DialogContent dir="rtl" className="sm:max-w-xl" closeDisabled={busy}>
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">استيراد العقود القديمة</DialogTitle>
          <DialogDescription>ارفع ملف CSV بالعقود. العملاء والمناديب يُطابَقون بالاسم، ويُنشأ غير الموجود منهم تلقائياً.</DialogDescription>
        </DialogHeader>

        <DialogBody className="space-y-4">
          {/* منطقة الإفلات: نقرة أو سحب. زر حقيقي كي تعمل بلوحة المفاتيح */}
          <button type="button" disabled={busy} onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}
            className={cn("flex w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-wait",
              over ? "border-primary bg-primary/5" : "border-border bg-secondary/20 hover:border-primary/50 hover:bg-secondary/40")}>
            <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              {phase === "checking" ? <Loader2 className="size-6 animate-spin" /> : file ? <FileSpreadsheet className="size-6" /> : <Upload className="size-6" />}
            </span>
            {file ? (
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-foreground" dir="auto">{file.name}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{phase === "checking" ? "جارٍ فحص الملف…" : "انقر لاختيار ملف آخر"}</span>
              </span>
            ) : (
              <span>
                <span className="block text-sm font-semibold text-foreground">اسحب ملف CSV هنا أو انقر للاختيار</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">حتى 2 ميجابايت · ملف Excel يُحفظ أولاً بصيغة CSV UTF-8</span>
              </span>
            )}
          </button>
          <input ref={input} type="file" accept=".csv,text/csv" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void choose(e.target.files?.[0])} />

          {error && <p role="alert" className="flex items-start gap-2 rounded-xl bg-destructive/10 p-3 text-sm text-destructive"><AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{error}</p>}

          {summary && <Preview s={summary} />}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-secondary/30 p-3">
            <p className="text-xs leading-5 text-muted-foreground">
              الأعمدة المطلوبة: {IMPORT_COLUMNS.filter((c) => c.required).map((c) => c.header).join("، ")}. الاختيارية:{" "}
              {IMPORT_COLUMNS.filter((c) => !c.required).map((c) => c.header).join("، ")}. «المسدَّد»: تم السداد (كامل المستحق شاملاً الضريبة)، أو مبلغ (5000)، أو نسبة (50%)، والفارغ = لم يُسدَّد شيء. نسبة العمولة الفارغة = 0.
            </p>
            <Button type="button" variant="ghost" className="h-9 rounded-full text-primary" onClick={downloadTemplate}>
              <Download data-icon="inline-start" />تحميل نموذج CSV
            </Button>
          </div>
        </DialogBody>

        <DialogFooter>
          {phase === "importing" && <span role="status" className="flex items-center gap-2 self-center text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-4 animate-spin" />جارٍ الاستيراد…</span>}
          <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => { setOpen(false); reset(); }}>إلغاء</Button>
          <Button type="button" size="action" disabled={busy || blocked} onClick={commit}>
            {phase === "importing" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <CheckCircle2 data-icon="inline-start" />}
            {summary && summary.imported > 0 ? `استيراد ${contractsN(summary.imported)}` : "استيراد"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** نتيجة الفحص: الأعداد، ثم أسماء ما سيُنشأ، ثم الأخطاء برقم السطر (تمنع الاستيراد حتى تُصحح) */
function Preview({ s }: { s: ImportSummary }) {
  if (s.missing.length) return (
    <div role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
      أعمدة مطلوبة غير موجودة في رأس الملف: <strong>{s.missing.join("، ")}</strong>. حمّل النموذج وانسخ رأسه.
    </div>
  );
  const stats: [string, number][] = [["سيُستورد", s.imported], ["عملاء جدد", s.newClients.length], ["مناديب جدد", s.newAgents.length], ["موجودة مسبقاً", s.skipped.length]];
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map(([label, n]) => (
          <div key={label} className="rounded-xl bg-white p-3 text-center shadow-sm ring-1 ring-black/5">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 text-xl font-bold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
      {s.newClients.length > 0 && <Names title="العملاء الجدد" names={s.newClients} />}
      {s.newAgents.length > 0 && <Names title="المناديب الجدد" names={s.newAgents} />}
      {s.skipped.length > 0 && <Names title="تُخطّى (رقم العقد موجود مسبقاً)" names={s.skipped.map((x) => x.serial)} ltr />}
      {s.errors.length > 0 && (
        <div role="alert" className="rounded-xl bg-destructive/10 p-3">
          <p className="flex items-center gap-2 text-sm font-semibold text-destructive"><X aria-hidden="true" className="size-4" />صحّح هذه الأسطر في الملف ثم ارفعه مجدداً ({s.errors.length})</p>
          <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-sm text-destructive">
            {s.errors.slice(0, 100).map((e, i) => <li key={i}><span className="font-semibold">السطر <bdi>{e.line}</bdi>:</span> {e.message}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function Names({ title, names, ltr }: { title: string; names: string[]; ltr?: boolean }) {
  return (
    <details className="rounded-xl bg-secondary/30 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">{title} ({names.length})</summary>
      <p className="mt-1.5 leading-6 text-muted-foreground">{names.map((n, i) => <span key={i}>{i > 0 && "، "}<bdi dir={ltr ? "ltr" : undefined}>{n}</bdi></span>)}</p>
    </details>
  );
}
