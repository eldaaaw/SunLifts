"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";

const field = "h-12 w-40 rounded-2xl border-0 bg-secondary px-4 text-center text-base tracking-[0.4em] outline-none focus-visible:ring-2 focus-visible:ring-ring/40";
const btn = "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-[var(--primary-hover)] disabled:opacity-60";

async function post(body: unknown) {
  const res = await fetch("/api/account/verify-phone", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر تنفيذ الطلب");
  return j;
}

/** توثيق جوال مالك المنشأة: إرسال رمز إلى جوال المدير ثم إدخاله */
export function VerifyPhoneCard() {
  const router = useRouter();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(null); try { await fn(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } };
  return (
    <div className="grid max-w-md gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
      <p className="text-sm text-muted-foreground">نرسل رمزاً إلى جوالك المسجَّل لتأكيد أنه جوال المنشأة الصحيح.</p>
      {!sentTo ? (
        <button type="button" className={`${btn} justify-self-start`} disabled={busy} onClick={() => run(async () => { const j = await post({ action: "send" }); setSentTo(j.to); })}>
          {busy && <LoaderCircle aria-hidden="true" size={16} className="animate-spin" />}إرسال رمز التوثيق
        </button>
      ) : (
        <form className="flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await post({ action: "confirm", code }); router.refresh(); }); }}>
          <span className="basis-full text-sm" role="status">أُرسل الرمز إلى <bdi dir="ltr">{sentTo}</bdi></span>
          <label htmlFor="vp-code" className="sr-only">رمز التوثيق</label>
          <input id="vp-code" className={field} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required />
          <button type="submit" className={btn} disabled={busy || code.length !== 6}>توثيق</button>
        </form>
      )}
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </div>
  );
}
