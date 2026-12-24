"use client";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, ReceiptText } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { Select } from "./ui/select";
import { DatePicker } from "./date-picker";
import { money } from "@/lib/totals";
import { splitGross } from "@/lib/tracking-labels";
import type { ClaimOptions, ClaimRef, ClaimType } from "@/lib/ledger";

/**
 * يجلب خطاب المطالبة (PDF) ويفتحه في نافذة فُتحت مسبقاً عند الضغط (فلا يمنعها مانع النوافذ المنبثقة).
 * يرمي برسالة الخادم نفسها عند الفشل، ويغلق النافذة الفارغة.
 */
export async function openClaimPdf(url: string, win: Window | null) {
  const res = await fetch(`${url}${url.includes("?") ? "&" : "?"}inline=1`);
  if (!res.ok) { win?.close(); throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "تعذّر توليد ملف PDF"); }
  const blob = URL.createObjectURL(await res.blob());
  if (win) win.location.href = blob; else window.open(blob, "_blank");
}

const asInput = (n: number) => (n > 0 ? n.toFixed(2) : "");

/**
 * إصدار مطالبة مالية على عقد صيانة أو عرض سعر. المصدر الافتراضي نوع الصفحة التي فُتحت منها، والمبلغ يُملأ بمتبقي المرجع
 * (قيمته − ما طولب به) عند تبديل المصدر أو العرض، ويبقى قابلاً للتعديل (مطالبة جزئية). تُحفظ في السجل المالي ثم يُفتح خطابها.
 */
export function FinancialClaimDialog({ from, onClose }: { from: { type: ClaimType; rootId: string }; onClose: () => void }) {
  const router = useRouter();
  const [opts, setOpts] = useState<ClaimOptions | null>(null);
  const [type, setType] = useState<ClaimType>(from.type);
  const [quoteId, setQuoteId] = useState(from.type === "quote" ? from.rootId : "");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());

  useEffect(() => {
    let live = true;
    fetch(`/api/claims/options?${from.type}=${from.rootId}`)
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? "تعذّر تحميل بيانات المطالبة"); return j as ClaimOptions; })
      .then((o) => {
        if (!live) return;
        setOpts(o);
        const q = o.quotes.find((x) => x.rootId === from.rootId) ?? o.quotes[0];
        if (q) setQuoteId(q.rootId);
        const first = from.type === "contract" ? o.contract : q;
        setAmount(asInput(first?.remaining ?? 0));
      }, (x) => { if (live) setErr((x as Error).message); });
    return () => { live = false; };
  }, [from.type, from.rootId]);

  const ref: ClaimRef | null = !opts ? null : type === "contract" ? opts.contract : opts.quotes.find((q) => q.rootId === quoteId) ?? null;
  // تبديل المصدر أو العرض يملأ المبلغ بمتبقي المرجع الجديد (ويبقى قابلاً للتعديل)
  function pick(next: ClaimType, nextQuote = quoteId) {
    setType(next); setQuoteId(nextQuote);
    const r = next === "contract" ? opts?.contract : opts?.quotes.find((q) => q.rootId === nextQuote);
    setAmount(asInput(r?.remaining ?? 0));
  }
  const ready = !!ref && Number(amount) > 0 && dueDate !== "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy || !ref) return;
    setBusy(true); setErr(null);
    const win = window.open("", "_blank");
    let pdfUrl: string;
    try {
      const res = await fetch("/api/invoices", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claimType: type, referenceId: ref.rootId, amount: Number(amount), dueDate }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر حفظ المطالبة");
      pdfUrl = j.pdfUrl;
      router.refresh();
    } catch (x) { win?.close(); setErr((x as Error).message); setBusy(false); return; }
    try { await openClaimPdf(pdfUrl, win); toast.success("صدرت المطالبة المالية وحُفظت في السجل المالي"); onClose(); }
    catch (x) { setErr(`حُفظت المطالبة في السجل المالي، لكن تعذّر توليد PDF: ${(x as Error).message}`); setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">إصدار مطالبة مالية</DialogTitle>
          <DialogDescription>تُحفظ في السجل المالي ويُصدر خطابها بصيغة PDF.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
          <DialogBody className="flex flex-col gap-5 px-6 pb-2">
            {/* المصدر: عقد الصيانة أو عرض السعر (المعطّل ما لا يوجد منه شيء يُطالَب به) */}
            <Tabs value={type} onValueChange={(v) => pick(v as ClaimType)} dir="rtl">
              <TabsList aria-label="مصدر المطالبة" className="w-full">
                <TabsTrigger value="contract" className="flex-1" disabled={busy || !opts?.contract}>عقد صيانة</TabsTrigger>
                <TabsTrigger value="quote" className="flex-1" disabled={busy || !opts?.quotes.length}>عرض سعر</TabsTrigger>
              </TabsList>
            </Tabs>
            {!opts ? (
              !err && <div className="flex justify-center py-4" role="status" aria-label="جارٍ التحميل"><Loader2 aria-hidden="true" className="size-5 animate-spin text-muted-foreground" /></div>
            ) : (
              <>
                {type === "quote" && opts.quotes.length > 1 && (
                  <div>
                    <label htmlFor="cl-quote" className="mb-1.5 block text-sm font-medium">عرض السعر</label>
                    <Select id="cl-quote" value={quoteId} disabled={busy} onChange={(e) => pick("quote", e.target.value)}>
                      {opts.quotes.map((q) => <option key={q.rootId} value={q.rootId}>{q.serial ?? "مسودة"} — {q.title}</option>)}
                    </Select>
                  </div>
                )}
                {ref && (
                  <p className="-mt-1 text-xs text-muted-foreground">
                    {type === "contract" ? "العقد" : "عرض السعر"} <bdi dir="ltr" className="font-mono">{ref.serial ?? "مسودة"}</bdi> ·
                    المستحق شامل الضريبة <bdi dir="ltr" className="tabular-nums">{money(ref.total)}</bdi> ⃁ · طولب به <bdi dir="ltr" className="tabular-nums">{money(ref.claimed)}</bdi> ⃁
                    {ref.opening > 0 && <> · مسدَّد خارج النظام <bdi dir="ltr" className="tabular-nums">{money(ref.opening)}</bdi> ⃁</>}
                  </p>
                )}
                <div className="flex flex-col items-center">
                  <label htmlFor="cl-amount" className="mb-2 text-sm font-medium text-muted-foreground">مبلغ المطالبة (شامل الضريبة)</label>
                  <div className="relative w-full max-w-xs">
                    <input id="cl-amount" required type="number" min={0.01} step="0.01" inputMode="decimal" dir="ltr" placeholder="0.00" disabled={busy}
                      className="min-h-16 w-full rounded-2xl border border-border/60 bg-muted/30 px-12 text-center font-mono text-3xl font-bold tabular-nums outline-none [appearance:textfield] focus-visible:border-slate-900 focus-visible:ring-2 focus-visible:ring-slate-900/15 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      value={amount} onChange={(e) => setAmount(e.target.value)} />
                    <span aria-hidden="true" className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-xl text-muted-foreground">⃁</span>
                  </div>
                  {ref && Number(amount) > 0 && (() => {
                    // التقسيم كما ستحفظه القاعدة (Trigger invoices_vat_split): قبل الضريبة + الضريبة = الإجمالي بالهللة
                    const sp = splitGross(Number(amount), ref.vatRate);
                    return <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">شامل الضريبة: قبلها <bdi dir="ltr" className="tabular-nums">{money(sp.net)}</bdi> + ضريبة {ref.vatRate}% <bdi dir="ltr" className="tabular-nums">{money(sp.vat)}</bdi></p>;
                  })()}
                  {ref && ref.remaining <= 0 && <p className="mt-2 text-xs text-muted-foreground">لا متبقٍ للمطالبة به؛ أدخل المبلغ يدوياً إن لزم (الزيادة تظهر رصيداً دائناً للعميل).</p>}
                </div>
                <div>
                  <label htmlFor="cl-due" className="mb-1.5 block text-sm font-medium">آخر موعد للسداد</label>
                  <DatePicker id="cl-due" value={dueDate} onChange={setDueDate} min={today} disabled={busy} />
                </div>
              </>
            )}
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="px-6 pt-4 pb-6">
            <Button type="submit" disabled={!ready || busy} className="h-11 w-full rounded-lg bg-slate-900 text-base font-semibold text-white hover:bg-slate-800 focus-visible:ring-slate-900/30">
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الحفظ والإصدار…" : "حفظ وإصدار المطالبة"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** زر «إصدار مطالبة مالية» مع نافذته، لصفحات تُرسم في الخادم (صفحة عرض السعر) */
export function FinancialClaimButton({ from }: { from: { type: ClaimType; rootId: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => setOpen(true)}>
        <ReceiptText data-icon="inline-start" />إصدار مطالبة مالية
      </Button>
      {open && <FinancialClaimDialog from={from} onClose={() => setOpen(false)} />}
    </>
  );
}
