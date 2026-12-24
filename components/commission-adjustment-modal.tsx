"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Scale, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { fieldClassName } from "@/components/ui/field";
import { money } from "@/lib/totals";
import { fmtDateTime } from "@/components/archive-ui";
import type { Adjustment } from "@/lib/agents";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}

/**
 * تسوية عمولة المندوب: زيادة أو خصم بسبب مكتوب، فوق العمولة المحسوبة. الاتجاه مفتاح «زيادة / خصم»
 * والمبلغ موجب دائماً (أوضح من كتابة سالب على لوحة الجوال). العمولة لا تنزل عن صفر.
 */
export function CommissionAdjustmentModal({ rootId, current }: { rootId: string; current: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [dir, setDir] = useState<"raise" | "deduct">("raise");
  const [amount, setAmount] = useState(""); const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const n = Number(amount);
  const after = Number.isFinite(n) && n > 0 ? Math.max(0, current + (dir === "raise" ? n : -n)) : null;

  function reset(o: boolean) {
    if (busy) return;
    setOpen(o);
    if (o) { setDir("raise"); setAmount(""); setReason(""); setErr(null); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!reason.trim()) { setErr("اكتب سبب التسوية"); return; }
    setBusy(true); setErr(null);
    try {
      await call(`/api/commissions/${rootId}/adjustments`, "POST", { amount: dir === "raise" ? n : -n, reason });
      toast.success(dir === "raise" ? "سُجّلت الزيادة" : "سُجّل الخصم"); setOpen(false); router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogTrigger asChild>
        <Button type="button" variant="secondary" className="min-h-9 shrink-0 rounded-full px-4 text-sm font-semibold"><Scale data-icon="inline-start" />تسوية</Button>
      </DialogTrigger>
      <DialogContent dir="rtl" className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! animate-in fade-in zoom-in-95 sm:max-w-md" closeDisabled={busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">تسوية العمولة</DialogTitle>
          <DialogDescription>العمولة الحالية <bdi dir="ltr" className="font-mono tabular-nums">{money(current)}</bdi> ⃁. التسوية تُضاف إليها أو تُخصم منها.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={save}>
          <DialogBody className="flex flex-col gap-5 px-6 pb-2">
            <SegmentedControl variant="compact" label="نوع التسوية" value={dir} onChange={setDir}
              options={[{ value: "raise", label: "زيادة" }, { value: "deduct", label: "خصم" }]} />
            <div className="flex flex-col items-center">
              <label htmlFor="adj-amount" className="mb-2 text-sm font-medium text-muted-foreground">مبلغ التسوية</label>
              <div className="relative w-full max-w-xs">
                <span aria-hidden="true" className={`pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-2xl font-bold ${dir === "raise" ? "text-green-600" : "text-red-600"}`}>{dir === "raise" ? "+" : "−"}</span>
                <input id="adj-amount" required type="number" min={0.01} step="0.01" inputMode="decimal" dir="ltr" placeholder="0.00" autoFocus
                  className="min-h-16 w-full rounded-2xl border border-border/50 bg-muted/30 px-12 text-center font-mono text-3xl font-bold tabular-nums outline-none focus-visible:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary/30"
                  value={amount} onChange={(e) => { setAmount(e.target.value); setErr(null); }} />
                <span aria-hidden="true" className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 text-xl text-muted-foreground">⃁</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground" aria-live="polite">
                {after !== null ? <>العمولة بعد التسوية <bdi dir="ltr" className="font-mono font-semibold tabular-nums text-foreground">{money(after)}</bdi> ⃁</> : " "}
              </p>
            </div>
            <div>
              <label htmlFor="adj-reason" className="mb-1.5 block text-sm font-medium">سبب التسوية <span aria-hidden="true" className="text-red-600">*</span></label>
              <textarea id="adj-reason" required aria-required="true" rows={3} maxLength={500} className={`${fieldClassName} resize-y py-2.5 leading-relaxed`}
                placeholder={dir === "raise" ? "مثال: زيادة تشجيعية" : "مثال: خصم بسبب تأخير"} value={reason} onChange={(e) => { setReason(e.target.value); setErr(null); }} />
            </div>
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="px-6 pt-4 pb-6">
            <Button type="submit" size="lg" disabled={busy || !(n > 0) || !reason.trim()} className="h-12 w-full rounded-2xl bg-blue-600 text-base font-bold text-white hover:bg-blue-700">
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الحفظ…" : "حفظ التسوية"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** قائمة التسويات في قسم العمولة، بحذف التسوية الخاطئة لمن يدير المناديب */
export function AdjustmentList({ items, canManage }: { items: Adjustment[]; canManage: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  if (!items.length) return null;
  async function del(a: Adjustment) {
    if (!window.confirm("حذف هذه التسوية؟")) return;
    setBusy(a.id);
    try { await call(`/api/commissions/adjustments/${a.id}`, "DELETE"); toast.success("حُذفت التسوية"); router.refresh(); }
    catch (x) { toast.error((x as Error).message); } finally { setBusy(null); }
  }
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-muted-foreground">التسويات</h3>
      <ul className="divide-y divide-black/5 overflow-hidden rounded-2xl bg-secondary/40">
        {items.map((a) => (
          <li key={a.id} className="flex cursor-default items-center gap-3 px-4 py-2.5 text-sm transition-colors hover:bg-muted/50">
            <span className={`shrink-0 font-mono font-bold tabular-nums ${a.amount > 0 ? "text-green-700" : "text-red-700"}`}><bdi dir="ltr">{a.amount > 0 ? "+" : "−"}{money(Math.abs(a.amount))}</bdi></span>
            <span className="min-w-0 flex-1 truncate">{a.reason}</span>
            <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{a.by && `${a.by} · `}{fmtDateTime(a.at)}</span>
            {canManage && (
              <button type="button" aria-label="حذف التسوية" disabled={busy === a.id} onClick={() => void del(a)}
                className="press-feedback flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-red-50 hover:text-red-600 disabled:opacity-50"><Trash2 className="size-4" /></button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
