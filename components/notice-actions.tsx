"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn, ui } from "./archive-ui";
import { SettleRemainingButton } from "./balance-actions";

async function put(url: string, body: unknown, method = "PUT") {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
}
const addDays = (n: number) => new Date(Date.now() + 3 * 3600_000 + n * 86400000).toISOString().slice(0, 10);   // توقيت الرياض تقريباً
const today = () => addDays(0);

/** أزرار معالجة التنبيه من صفحة الإشعارات مباشرة */
export function NoticeActions({ kind, rootId, amount }: { kind: "unpaid" | "civil_defense" | "quote_sent" | "inspection"; rootId: string; amount?: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [date, setDate] = useState("");
  async function run(url: string, body: unknown, method = "PUT") {
    setBusy(true); setErr(null);
    try { await put(url, body, method); router.refresh(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const T = `/api/tracking/${rootId}`;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {kind === "unpaid" && (
        <>
          {/* «تم السداد» = تحصيل المتبقي في السجل المالي (الحالة محسوبة منه) */}
          <SettleRemainingButton kind="contract" rootId={rootId} outstanding={amount} label="تم السداد" className={btn.secondary} />
          <button className={btn.secondary} disabled={busy} onClick={() => run(T, { remindOn: addDays(3) })}>ذكّرني بعد 3 أيام</button>
          <button className={btn.secondary} disabled={busy} onClick={() => run(T, { remindOn: addDays(7) })}>بعد أسبوع</button>
          <label className="sr-only" htmlFor={`rd-${rootId}`}>تاريخ التذكير</label>
          <input id={`rd-${rootId}`} type="date" min={today()} className={`${ui.field} w-40`} value={date} onChange={(e) => setDate(e.target.value)} />
          <button className={btn.secondary} disabled={busy || !date} onClick={() => run(T, { remindOn: date })}>تحديد التذكير</button>
        </>
      )}
      {kind === "civil_defense" && (
        <>
          <button className={btn.primary} disabled={busy} onClick={() => run(T, { cdAckAt: today() })}>تمت المتابعة (التذكير القادم بعد 5 أيام)</button>
          <SettleRemainingButton kind="contract" rootId={rootId} outstanding={amount} label="تم السداد" className={btn.secondary} />
        </>
      )}
      {kind === "quote_sent" && (
        <>
          <button className={btn.primary} disabled={busy} onClick={() => run(`/api/quote-tracking/${rootId}`, { status: "approved" })}>تم التعميد</button>
          <button className={btn.secondary} disabled={busy} onClick={() => run(`/api/quote-tracking/${rootId}`, { status: "rejected" })}>مرفوض</button>
        </>
      )}
      {kind === "inspection" && (
        <>
          {/* الإنهاء يمر بقائمة الفحص في شاشة التنفيذ، لا بتغيير الحالة مباشرة */}
          <a className={btn.primary} href={`/inspections/${rootId}`}>تنفيذ المعاينة</a>
          <a className={btn.secondary} href={`/inspections/${rootId}`}>فتح المعاينة</a>
        </>
      )}
      {err && <span role="alert" className="text-sm text-red-700">{err}</span>}
    </div>
  );
}
