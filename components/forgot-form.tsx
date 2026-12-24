"use client";
import { useState } from "react";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";

const field = "h-14 w-full rounded-2xl border-0 bg-secondary px-4 text-base text-foreground outline-none transition-colors hover:bg-muted focus:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60";
const label = "mb-2 block text-[13px] font-medium text-muted-foreground";
const primary = "mt-6 flex h-13 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-6 text-base font-medium text-primary-foreground hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-60";

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر تنفيذ الطلب");
  return j;
}

/** استعادة كلمة المرور بخطوتين: الحساب => رمز إلى الجوال، ثم الرمز + كلمة مرور جديدة */
export function ForgotForm({ companyCode, askCompany }: { companyCode: string; askCompany: boolean }) {
  const [step, setStep] = useState<"ask" | "code" | "done">("ask");
  const [c, setC] = useState(companyCode); const [u, setU] = useState("");
  const [code, setCode] = useState(""); const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [note, setNote] = useState<string | null>(null);
  const company = askCompany ? { company: c } : {};

  async function run(fn: () => Promise<void>) {
    setBusy(true); setErr(null);
    try { await fn(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  if (step === "done") return (
    <div className="text-center">
      <p role="status" className="text-[15px] leading-relaxed">تغيّرت كلمة المرور، وخرج الحساب من كل الأجهزة. ادخل الآن بكلمتك الجديدة.</p>
      <Link href="/login" className={primary}>تسجيل الدخول</Link>
    </div>
  );
  return step === "ask" ? (
    <form onSubmit={(e) => { e.preventDefault(); run(async () => { const j = await post("/api/auth/forgot", { ...company, username: u }); setNote(j.message); setStep("code"); }); }}>
      {askCompany && <div className="mb-5"><label htmlFor="fc" className={label}>رمز المنشأة</label>
        <input id="fc" className={field} dir="ltr" autoCapitalize="none" spellCheck={false} value={c} onChange={(e) => setC(e.target.value)} disabled={busy} required /></div>}
      <div><label htmlFor="fu" className={label}>اسم المستخدم أو رقم الجوال</label>
        <input id="fu" className={field} dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} value={u} onChange={(e) => setU(e.target.value)} disabled={busy} required /></div>
      {err && <p role="alert" className="mt-4 text-sm text-destructive">{err}</p>}
      <button type="submit" className={primary} disabled={busy}>{busy && <LoaderCircle aria-hidden="true" size={18} className="animate-spin motion-reduce:animate-none" />}إرسال رمز التحقق</button>
    </form>
  ) : (
    <form onSubmit={(e) => { e.preventDefault(); run(async () => { await post("/api/auth/reset", { ...company, username: u, code, password: pw }); setStep("done"); }); }}>
      {note && <p role="status" className="mb-5 text-[15px] leading-relaxed text-muted-foreground">{note}</p>}
      <div><label htmlFor="fk" className={label}>رمز التحقق (6 أرقام)</label>
        <input id="fk" className={`${field} tracking-[0.4em]`} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} disabled={busy} required /></div>
      <div className="mt-5"><label htmlFor="fp" className={label}>كلمة المرور الجديدة (8 أحرف فأكثر)</label>
        <input id="fp" type="password" className={field} dir="ltr" autoComplete="new-password" minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} disabled={busy} required /></div>
      {err && <p role="alert" className="mt-4 text-sm text-destructive">{err}</p>}
      <button type="submit" className={primary} disabled={busy}>{busy && <LoaderCircle aria-hidden="true" size={18} className="animate-spin motion-reduce:animate-none" />}تغيير كلمة المرور</button>
      <button type="button" onClick={() => { setStep("ask"); setCode(""); setErr(null); }} className="mt-4 w-full cursor-pointer text-center text-sm text-primary underline-offset-4 hover:underline" disabled={busy}>طلب رمز جديد</button>
    </form>
  );
}
