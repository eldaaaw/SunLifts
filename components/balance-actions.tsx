"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { fieldClassName } from "./ui/field";
import { money } from "@/lib/totals";
import type { Balance } from "@/lib/tracking-labels";

type Kind = "contract" | "quote";
const lbl = "mb-1.5 block text-sm font-medium";

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}

/**
 * «تم السداد»: يسجّل تحصيل كل المتبقي في السجل المالي (يُكمل المطالبات المفتوحة ويُصدر مطالبة بغير المطالَب به)،
 * فتصير الحالة «تم السداد» لأنها محسوبة من المقبوضات، لا بتغيير علامة.
 */
export function SettleRemainingButton({ kind, rootId, outstanding, label = "تسجيل تحصيل المتبقي", className }: {
  kind: Kind; rootId: string; outstanding?: number; label?: string; className?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run() {
    const what = outstanding != null ? ` (${money(outstanding)} ⃁ شاملة الضريبة)` : "";
    if (!window.confirm(`سيُسجَّل في السجل المالي تحصيل كل المتبقي${what} بتاريخ اليوم. متابعة؟`)) return;
    setBusy(true);
    try {
      const r = await send("/api/balances/settle", "POST", { kind, rootId });
      toast.success(`سُجِّل تحصيل ${money(r.amount)} ⃁`);
      router.refresh();
    } catch (x) { toast.error((x as Error).message); } finally { setBusy(false); }
  }
  return <button type="button" className={className} disabled={busy} onClick={run}>{busy ? "جارٍ التسجيل…" : label}</button>;
}

/**
 * المسدَّد خارج النظام (رصيد افتتاحي، أو استثناء موثَّق): لمن يملك payments.opening، بسبب مكتوب ورقم سري،
 * ويُسجَّل القديم والجديد والسبب في سجل العمليات.
 */
export function OpeningPaidEditor({ kind, rootId, balance }: { kind: Kind; rootId: string; balance: Balance }) {
  const router = useRouter();
  const [amount, setAmount] = useState(balance.openingPaid ? balance.openingPaid.toFixed(2) : "");
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await send("/api/balances/opening", "PUT", { kind, rootId, amount: Number(amount || 0), reason, password });
      setPassword(""); setReason("");
      toast.success("حُفظ المسدَّد خارج النظام وسُجِّل في سجل العمليات");
      router.refresh();
    } catch (x) { setErr((x as Error).message); setPassword(""); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <p className="text-xs text-muted-foreground sm:col-span-2">
        مبلغ سُدِّد خارج السجل المالي (قبل بدء النظام، أو بترتيب موثَّق). يغيّر حالة السداد دون تحصيل، فيُطلب سبب ورقم سري ويُسجَّل في سجل العمليات.
        الحد الأقصى المستحق شامل الضريبة <bdi dir="ltr" className="tabular-nums">{money(balance.billable)}</bdi> ⃁.
      </p>
      <div>
        <label className={lbl} htmlFor={`op-a-${rootId}`}>المبلغ شامل الضريبة</label>
        <input id={`op-a-${rootId}`} type="number" min={0} step="0.01" inputMode="decimal" dir="ltr" required className={`${fieldClassName} text-right tabular-nums`}
          value={amount} disabled={busy} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div>
        <label className={lbl} htmlFor={`op-p-${rootId}`}>رقمك السري</label>
        <input id={`op-p-${rootId}`} type="password" autoComplete="current-password" required className={fieldClassName}
          value={password} disabled={busy} onChange={(e) => setPassword(e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <label className={lbl} htmlFor={`op-r-${rootId}`}>السبب</label>
        <input id={`op-r-${rootId}`} required maxLength={500} className={fieldClassName} placeholder="مثال: سُدِّد نقداً قبل بدء النظام، بإيصال رقم 123"
          value={reason} disabled={busy} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 sm:col-span-2">
        {err && <p role="alert" className="me-auto text-sm text-red-700">{err}</p>}
        <Button type="submit" variant="outline" disabled={busy || !reason.trim() || !password} className="min-h-11 rounded-xl px-6 font-semibold">
          {busy ? "جارٍ الحفظ…" : "حفظ المسدَّد خارج النظام"}
        </Button>
      </div>
    </form>
  );
}
