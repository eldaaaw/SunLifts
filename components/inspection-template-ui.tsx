"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn, ui } from "./archive-ui";
import { DEFAULT_CHECK_ITEMS, type CheckItem } from "@/lib/inspection-types";

const DEFAULTS: CheckItem[] = DEFAULT_CHECK_ITEMS;

/** محرر قائمة الفحص: إضافة وحذف وترتيب وتعديل النص */
export function CheckTemplateEditor({ initial }: { initial: CheckItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState<{ id?: string; label: string }[]>(initial.map((i) => ({ ...i })));
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  const move = (i: number, d: -1 | 1) => setItems((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  async function call(method: "PUT" | "DELETE") {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch("/api/inspections/template", { method, ...(method === "PUT" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items }) } : {}) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.issues?.[0]?.message ?? j.error ?? "تعذّر الحفظ");
      setMsg({ t: method === "PUT" ? "تم حفظ القائمة." : "عادت القائمة الافتراضية." });
      if (method === "DELETE") { setItems(initialDefaults); }
      else setItems(j.items);
      router.refresh();
    } catch (e) { setMsg({ t: (e as Error).message, bad: true }); } finally { setBusy(false); }
  }
  const initialDefaults = DEFAULTS;
  return (
    <div className="space-y-3">
      <ol className={`${ui.card} divide-y divide-[var(--brand-border)]`}>
        {items.map((it, i) => (
          <li key={it.id ?? `new-${i}`} className="flex items-center gap-2 p-2">
            <span className="w-6 text-center text-sm tabular-nums text-[var(--brand-muted)]">{i + 1}</span>
            <input aria-label={`البند ${i + 1}`} className={ui.field} value={it.label} maxLength={200} onChange={(e) => setItems((l) => l.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
            <button type="button" className={btn.secondary} aria-label="للأعلى" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button type="button" className={btn.secondary} aria-label="للأسفل" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button type="button" className={btn.danger} onClick={() => setItems((l) => l.filter((_, j) => j !== i))}>حذف</button>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn.secondary} disabled={items.length >= 40} onClick={() => setItems((l) => [...l, { label: "" }])}>+ إضافة بند</button>
        <button type="button" className={btn.primary} disabled={busy} onClick={() => call("PUT")}>حفظ القائمة</button>
        <button type="button" className={`${btn.danger} ms-auto`} disabled={busy} onClick={() => window.confirm("العودة إلى القائمة الافتراضية (11 بنداً)؟") && call("DELETE")}>استعادة الافتراضي</button>
      </div>
      {msg && <p role={msg.bad ? "alert" : "status"} className={`text-sm ${msg.bad ? "text-red-700" : "font-semibold text-emerald-800"}`}>{msg.t}</p>}
    </div>
  );
}
