"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LoaderCircle, X } from "lucide-react";

const field = "h-12 w-full rounded-2xl border-0 bg-secondary px-4 text-base text-foreground outline-none transition-colors hover:bg-muted focus:bg-muted focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60 aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-destructive/50";
const label = "mb-1.5 block text-[13px] font-medium text-muted-foreground";
type Field = "companyName" | "companyCode" | "ownerName" | "username" | "phone" | "password" | "terms";
type SlugState = { state: "idle" | "checking" | "ok" | "bad"; message?: string };

/** نموذج إنشاء منشأة: الرمز يُفحص أثناء الكتابة (GET /api/signup/slug)، والإرسال ينشئ المنشأة ويُدخل المالك مباشرة */
export function SignupForm({ termsUrl }: { termsUrl?: string }) {
  const router = useRouter();
  const [v, setV] = useState({ companyName: "", companyCode: "", ownerName: "", username: "", phone: "", password: "", website: "" });
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; field?: Field } | null>(null);
  const [slug, setSlug] = useState<SlugState>({ state: "idle" });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });

  // فحص الرمز أثناء الكتابة: بعد توقف 400ms، ويُلغى الطلب السابق إن كُتب غيره
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const inflight = useRef<AbortController | null>(null);
  useEffect(() => () => { clearTimeout(timer.current); inflight.current?.abort(); }, []);
  function onCode(e: React.ChangeEvent<HTMLInputElement>) {
    setV({ ...v, companyCode: e.target.value });
    clearTimeout(timer.current); inflight.current?.abort();
    const c = e.target.value.trim().toLowerCase();
    if (!c) { setSlug({ state: "idle" }); return; }
    setSlug({ state: "checking" });
    timer.current = setTimeout(async () => {
      const ctl = new AbortController(); inflight.current = ctl;
      try {
        const r = await fetch(`/api/signup/slug?c=${encodeURIComponent(c)}`, { signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        setSlug(j.ok ? { state: "ok" } : { state: "bad", message: j.message ?? "تعذّر الفحص" });
      } catch { /* أُلغي */ }
    }, 400);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...v, terms }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErr({ message: j.error ?? "تعذّر إنشاء المنشأة", field: j.field }); setBusy(false); return; }
      router.replace(j.redirect ?? "/");
      router.refresh();
    } catch { setErr({ message: "تعذّر الاتصال، أعد المحاولة" }); setBusy(false); }
  }
  const bad = (f: Field) => (err?.field === f ? true : undefined);
  return (
    <form onSubmit={submit} aria-busy={busy} aria-describedby={err ? "su-error" : undefined} className="flex flex-col gap-4" noValidate>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-sm font-semibold">المنشأة</legend>
        <div><label htmlFor="su-cn" className={label}>اسم المنشأة</label>
          <input id="su-cn" className={field} autoComplete="organization" value={v.companyName} onChange={set("companyName")} disabled={busy} required aria-invalid={bad("companyName")} /></div>
        <div><label htmlFor="su-cc" className={label}>رمز المنشأة <span className="font-normal">(للدخول، بالإنجليزية مثل al-noor)</span></label>
          <input id="su-cc" className={field} dir="ltr" autoCapitalize="none" spellCheck={false} value={v.companyCode} onChange={onCode} disabled={busy} required
            aria-invalid={bad("companyCode") ?? (slug.state === "bad" ? true : undefined)} aria-describedby="su-cc-st" />
          <p id="su-cc-st" role="status" className="mt-1.5 flex min-h-5 items-center gap-1.5 text-[13px]">
            {slug.state === "checking" && <><LoaderCircle aria-hidden="true" size={14} className="animate-spin motion-reduce:animate-none" /><span className="text-muted-foreground">جارٍ الفحص…</span></>}
            {slug.state === "ok" && <><Check aria-hidden="true" size={14} className="text-emerald-600" /><span className="text-emerald-700">الرمز متاح</span></>}
            {slug.state === "bad" && <><X aria-hidden="true" size={14} className="text-destructive" /><span className="text-destructive">{slug.message}</span></>}
          </p></div>
      </fieldset>
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-1 text-sm font-semibold">حساب المالك (مدير المنشأة)</legend>
        <div><label htmlFor="su-on" className={label}>اسمك</label>
          <input id="su-on" className={field} autoComplete="name" value={v.ownerName} onChange={set("ownerName")} disabled={busy} required aria-invalid={bad("ownerName")} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label htmlFor="su-u" className={label}>اسم المستخدم</label>
            <input id="su-u" className={field} dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false} value={v.username} onChange={set("username")} disabled={busy} required aria-invalid={bad("username")} /></div>
          <div><label htmlFor="su-ph" className={label}>الجوال</label>
            <input id="su-ph" type="tel" inputMode="tel" dir="ltr" autoComplete="tel" placeholder="05XXXXXXXX" className={`${field} text-right`} value={v.phone} onChange={set("phone")} disabled={busy} required aria-invalid={bad("phone")} /></div>
        </div>
        <div><label htmlFor="su-pw" className={label}>كلمة المرور <span className="font-normal">(10 أحرف فأكثر)</span></label>
          <input id="su-pw" type="password" dir="ltr" autoComplete="new-password" minLength={10} className={field} value={v.password} onChange={set("password")} disabled={busy} required aria-invalid={bad("password")} /></div>
      </fieldset>
      {/* فخ للبرامج الآلية: مخفي عن البشر وقارئات الشاشة */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="su-web">الموقع</label>
        <input id="su-web" tabIndex={-1} autoComplete="off" value={v.website} onChange={set("website")} />
      </div>
      <label className="flex items-start gap-3 text-sm leading-relaxed">
        <input type="checkbox" className="mt-1 size-4 shrink-0 accent-[var(--primary)]" checked={terms} onChange={(e) => setTerms(e.target.checked)} disabled={busy} aria-invalid={bad("terms")} />
        <span>
          أوافق على {termsUrl ? <a href={termsUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline-offset-4 hover:underline">شروط الاستخدام وسياسة الخصوصية</a> : "شروط الاستخدام وسياسة الخصوصية"}،
          وعلى معالجة بيانات المنشأة والحساب لتقديم الخدمة وفق نظام حماية البيانات الشخصية.
        </span>
      </label>
      {err && <p id="su-error" role="alert" className="text-sm leading-relaxed text-destructive">{err.message}</p>}
      <button type="submit" disabled={busy || !terms}
        className="mt-2 flex h-13 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-primary px-6 text-base font-medium text-primary-foreground hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60">
        {busy && <LoaderCircle aria-hidden="true" size={18} className="animate-spin motion-reduce:animate-none" />}
        {busy ? "جارٍ إنشاء المنشأة…" : "إنشاء المنشأة"}
      </button>
    </form>
  );
}
