"use client";
import { createContext, useContext, useState, type ReactNode } from "react";
import { btn } from "./archive-ui";

type Res = { url: string; text: string; wa: string; phone: string | null; recipient: string };
type ShareCtx = {
  send: (to: "client" | "agent", from: string, agentId?: string) => Promise<void>;
  busy: "client" | "agent" | null;
  last: (Res & { from: string }) | null;
  err: { msg: string; from: string } | null;
  copy: () => Promise<void>;
  copied: boolean;
};
const Ctx = createContext<ShareCtx | null>(null);

/**
 * إرسال نسخة العميل عبر واتساب (رابط مؤقت 7 أيام) للعميل أو للمندوب. لا يُرسَل شيء إلا بضغطك «إرسال» في واتساب.
 * المزوّد يجمع الحالة فيستعملها زر الرأس وبطاقة الإرسال معاً، وتظهر النتيجة بجانب الزر الذي ضُغط.
 */
export function ShareProvider({ id, docType, children }: { id: string; docType: "contract" | "quote"; children: ReactNode }) {
  const [busy, setBusy] = useState<"client" | "agent" | null>(null);
  const [err, setErr] = useState<ShareCtx["err"]>(null);
  const [last, setLast] = useState<ShareCtx["last"]>(null);
  const [copied, setCopied] = useState(false);

  async function send(to: "client" | "agent", from: string, agentId?: string) {
    // نفتح النافذة فوراً (قبل الانتظار) كي لا يحجبها المتصفح، ثم نوجّهها إلى واتساب
    const w = window.open("", "_blank");
    setBusy(to); setErr(null); setCopied(false);
    try {
      const res = await fetch(`/api/documents/${id}/share`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to, ...(to === "agent" && docType === "quote" ? { agentId } : {}) }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر إنشاء الرابط");
      setLast({ ...j, from });
      if (w) w.location.href = j.wa; else window.location.href = j.wa;
    } catch (e) { w?.close(); setErr({ msg: (e as Error).message, from }); } finally { setBusy(null); }
  }
  async function copy() {
    if (!last) return;
    try { await navigator.clipboard.writeText(last.text); setCopied(true); } catch { setErr({ msg: "تعذّر النسخ، انسخ الرابط يدوياً.", from: last.from }); }
  }
  return <Ctx.Provider value={{ send, busy, last, err, copy, copied }}>{children}</Ctx.Provider>;
}

export function useShare() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useShare خارج ShareProvider");
  return c;
}

/** نتيجة آخر إرسال (أو خطؤه) تحت الزر الذي أطلقه */
export function ShareStatus({ from }: { from: string }) {
  const { last, err, copy, copied } = useShare();
  if (err?.from === from) return <p role="alert" className="text-sm text-red-700">{err.msg}</p>;
  if (last?.from !== from) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-green-50 px-3 py-2 text-sm text-green-900">
      <span>جُهّزت رسالة إلى <b>{last.recipient}</b>{last.phone ? "" : " (لا يوجد رقم جوال صالح: اختر جهة الاتصال من واتساب)"}.</span>
      <button type="button" className={btn.link} onClick={copy}>{copied ? "تم النسخ" : "نسخ الرسالة"}</button>
      <a className={btn.link} href={last.wa} target="_blank" rel="noreferrer">فتح واتساب مجدداً</a>
    </div>
  );
}
