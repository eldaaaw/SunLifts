"use client";
import { useState } from "react";
import { Eye, EyeOff, LoaderCircle } from "lucide-react";

const field = "h-14 w-full rounded-2xl border-0 bg-secondary px-4 text-base text-foreground outline-none transition-colors hover:bg-muted focus:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60";
const label = "mb-2 block text-[13px] font-medium text-muted-foreground";

/** askCompany: حقل «رمز المنشأة» (يُخفى حين في التثبيت منشأة واحدة). companyCode: الرمز المتذكَّر على الجهاز أو من الرابط */
export function LoginForm({ next, companyCode, askCompany }: { next: string; companyCode: string; askCompany: boolean }) {
  const [c, setC] = useState(companyCode);
  const [u, setU] = useState(""); const [p, setP] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(askCompany ? { company: c } : {}), username: u, password: p }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر تسجيل الدخول");
      window.location.assign(next);            // تحميل كامل ليُقرأ الكوكي الجديد في الصفحة
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <form onSubmit={submit} aria-busy={busy} aria-describedby={err ? "login-error" : undefined}>
      {askCompany && (
        <div className="mb-5">
          <label htmlFor="lc" className={label}>رمز المنشأة</label>
          <input id="lc" name="company" className={field} dir="ltr" autoComplete="organization" autoCapitalize="none" spellCheck={false} value={c} onChange={(e) => setC(e.target.value)} disabled={busy} required />
        </div>
      )}
      <div>
        <label htmlFor="lu" className={label}>اسم المستخدم أو رقم الجوال</label>
        <input id="lu" name="username" className={field} dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} value={u} onChange={(e) => setU(e.target.value)} disabled={busy} required />
      </div>
      <div className="mt-5">
        <label htmlFor="lp" className={label}>كلمة المرور</label>
        <div className="relative">
          <input id="lp" name="password" type={showPassword ? "text" : "password"} className={`${field} pl-14`} dir="ltr" autoComplete="current-password" value={p} onChange={(e) => setP(e.target.value)} disabled={busy} required />
          <button
            type="button"
            aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}
            aria-controls="lp"
            aria-pressed={showPassword}
            onClick={() => setShowPassword((shown) => !shown)}
            disabled={busy}
            className="absolute top-1/2 left-1.5 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-wait"
          >
            {showPassword ? <EyeOff aria-hidden="true" size={19} strokeWidth={1.6} /> : <Eye aria-hidden="true" size={19} strokeWidth={1.6} />}
          </button>
        </div>
      </div>
      {err && <p id="login-error" role="alert" className="mt-4 text-sm leading-relaxed text-destructive">{err}</p>}
      <button
        type="submit"
        className="mt-8 flex h-13 w-full cursor-pointer items-center justify-center gap-2 rounded-full border-0 bg-primary px-6 text-base font-medium text-primary-foreground transition-colors hover:bg-[var(--primary-hover)] active:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-60"
        disabled={busy}
      >
        {busy && <LoaderCircle aria-hidden="true" size={18} className="animate-spin motion-reduce:animate-none" />}
        {busy ? "جارٍ الدخول…" : "تسجيل الدخول"}
      </button>
    </form>
  );
}
