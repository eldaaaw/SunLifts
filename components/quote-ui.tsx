"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn, ui } from "./archive-ui";
import { QUOTE_LABEL, QUOTE_STATUSES, type QuoteStatus, type QuoteTracking } from "@/lib/tracking-labels";
import { contractNumberText } from "@/lib/serial";

/** حالة عرض السعر (معدّ / تم إرساله / تم التعميد / تم التنفيذ / مرفوض) وملاحظته وربطه بعقد، في أي وقت حتى بعد الاعتماد.
 *  حالة الدفع لا تُحرَّر هنا: محسوبة من مطالبات العرض وتحصيلاتها (ترحيل 058) */
export function QuoteTrackingEditor({ rootId, initial, contracts }: {
  rootId: string; initial: QuoteTracking; contracts: { rootId: string; serial: string | null; legacy?: string | null; title: string }[];
}) {
  const router = useRouter();
  const [status, setStatus] = useState<QuoteStatus>(initial.status);
  const [note, setNote] = useState(initial.note);
  const [contract, setContract] = useState(initial.contractRootId);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null); setSaved(false);
    try {
      const res = await fetch(`/api/quote-tracking/${rootId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, note, contractRootId: contract }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر الحفظ");
      setSaved(true); router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const touch = <T,>(set: (v: T) => void) => (v: T) => { set(v); setSaved(false); };

  return (
    <form onSubmit={save} className="grid gap-3 sm:grid-cols-2 md:grid-cols-[1fr_1.2fr_2fr_auto]">
      <div>
        <label className={ui.label} htmlFor={`qs-${rootId}`}>حالة العرض</label>
        <select id={`qs-${rootId}`} className={ui.field} value={status} onChange={(e) => touch(setStatus)(e.target.value as QuoteStatus)}>
          {QUOTE_STATUSES.map((s) => <option key={s} value={s}>{QUOTE_LABEL[s]}</option>)}
        </select>
      </div>
      <div>
        <label className={ui.label} htmlFor={`qc-${rootId}`}>العقد المرتبط</label>
        <select id={`qc-${rootId}`} className={ui.field} value={contract} onChange={(e) => touch(setContract)(e.target.value)}>
          <option value="">— بلا ربط —</option>
          {contracts.map((c) => <option key={c.rootId} value={c.rootId}>{contractNumberText(c.serial, c.legacy)} — {c.title}</option>)}
        </select>
      </div>
      <div className="sm:col-span-2 md:col-span-1">
        <label className={ui.label} htmlFor={`qn-${rootId}`}>ملاحظة</label>
        <input id={`qn-${rootId}`} maxLength={500} className={ui.field} value={note} placeholder="مثال: أُرسل بالواتساب، بانتظار الرد" onChange={(e) => touch(setNote)(e.target.value)} />
      </div>
      <div className="flex items-end sm:col-span-2 md:col-span-1"><button type="submit" disabled={busy} className={`${btn.primary} w-full md:w-auto`}>{busy ? "جارٍ الحفظ…" : "حفظ"}</button></div>
      <div className="sm:col-span-2 md:col-span-4">
        {contracts.length === 0 && !contract && <p className="text-xs text-[var(--brand-muted)]">لا توجد عقود لهذا العميل للربط بها. أنشئ عرض السعر من صفحة العقد ليرتبط تلقائياً.</p>}
        {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
        {saved && <p role="status" className="text-sm text-accent-foreground">تم الحفظ.</p>}
      </div>
    </form>
  );
}
