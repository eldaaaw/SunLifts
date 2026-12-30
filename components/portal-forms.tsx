"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Loader2, LogOut } from "lucide-react";
import { cn } from "cn";
import { fileNameFromHeader } from "@/lib/file-name";
import { PRIORITY_HINT, TICKET_PRIORITIES, type TicketPriority } from "@/lib/tickets";
import { Button } from "@/components/ui/button";
import { fieldClassName } from "@/components/ui/field";
import { pmFetch } from "./pm-client";

const lbl = "mb-1.5 block text-sm font-medium";
const Err = ({ text }: { text: string | null }) => text && <p role="alert" className="text-sm leading-6 text-red-700">{text}</p>;
function Submit({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: string }) {
  return <Button type="submit" size="lg" disabled={busy || disabled} className="h-12 w-full rounded-full text-base font-bold">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{children}</Button>;
}

export function PortalSignOut() {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" aria-label="تسجيل الخروج" disabled={busy} className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50"
      onClick={async () => { setBusy(true); try { await pmFetch("/portal/api/logout", "POST"); window.location.assign("/portal/login"); } catch (e) { toast.error((e as Error).message); setBusy(false); } }}>
      <LogOut aria-hidden="true" className="size-5" />
    </button>
  );
}

export function PortalLoginForm({ companyCode, askCompany }: { companyCode: string; askCompany: boolean }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setErr(null);
    const f = new FormData(e.currentTarget);
    try {
      await pmFetch("/portal/api/login", "POST", { ...(askCompany ? { company: f.get("company") } : {}), phone: f.get("phone"), password: f.get("password") });
      window.location.assign("/portal");
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      {askCompany && <div><label htmlFor="pl-c" className={lbl}>رمز المنشأة</label><input id="pl-c" name="company" required dir="ltr" autoCapitalize="none" spellCheck={false} autoComplete="organization" defaultValue={companyCode} className={fieldClassName} /></div>}
      <div><label htmlFor="pl-u" className={lbl}>رقم الجوال</label><input id="pl-u" name="phone" required type="tel" inputMode="tel" dir="ltr" autoComplete="username" placeholder="05XXXXXXXX" className={fieldClassName} /></div>
      <div><label htmlFor="pl-p" className={lbl}>كلمة المرور</label><input id="pl-p" name="password" required type="password" dir="ltr" autoComplete="current-password" className={fieldClassName} /></div>
      <Err text={err} />
      <Submit busy={busy}>دخول</Submit>
    </form>
  );
}

export function PortalInviteForm({ token, phone }: { token: string; phone: string }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(null);
    const f = new FormData(e.currentTarget), password = String(f.get("password"));
    if (password !== f.get("again")) { setErr("كلمتا المرور غير متطابقتين"); return; }
    setBusy(true);
    try { await pmFetch("/portal/api/invite", "POST", { token, password }); window.location.replace("/portal"); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div><label htmlFor="pi-u" className={lbl}>رقم الجوال (للدخول لاحقاً)</label><input id="pi-u" name="username" readOnly dir="ltr" autoComplete="username" value={phone} className={cn(fieldClassName, "text-muted-foreground")} /></div>
      <div><label htmlFor="pi-p" className={lbl}>كلمة المرور</label><input id="pi-p" name="password" type="password" required minLength={8} maxLength={200} dir="ltr" autoComplete="new-password" aria-describedby="pi-h" className={fieldClassName} /><p id="pi-h" className="mt-1.5 text-xs text-muted-foreground">8 أحرف على الأقل</p></div>
      <div><label htmlFor="pi-a" className={lbl}>تأكيد كلمة المرور</label><input id="pi-a" name="again" type="password" required maxLength={200} dir="ltr" autoComplete="new-password" className={fieldClassName} /></div>
      <Err text={err} />
      <Submit busy={busy}>إنشاء الحساب والدخول</Submit>
    </form>
  );
}

export function BreakdownForm({ elevators, initial, phone }: { elevators: { id: string; label: string }[]; initial: string; phone: string }) {
  const router = useRouter();
  const [elevatorId, setElevator] = useState(initial || (elevators.length === 1 ? elevators[0].id : "")), [priority, setPriority] = useState<TicketPriority>("normal"), [description, setText] = useState("");
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await pmFetch<{ number: number }>("/portal/api/breakdowns", "POST", { elevatorId, priority, description });
      toast.success(`سُجّل البلاغ رقم ${r.number}`); setText(""); setPriority("normal"); router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={submit} aria-labelledby="bd-h" className="space-y-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
      <h2 id="bd-h" className="font-semibold">إبلاغ عن عطل</h2>
      <div><label htmlFor="bd-e" className={lbl}>المصعد</label>
        <select id="bd-e" required value={elevatorId} onChange={(e) => setElevator(e.target.value)} className={fieldClassName}><option value="">اختر المصعد</option>{elevators.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select></div>
      <fieldset><legend className={lbl}>حالة المصعد</legend>
        <div className="grid grid-cols-3 gap-2">{TICKET_PRIORITIES.map((p) => (
          <label key={p} className={cn("flex min-h-12 cursor-pointer items-center justify-center rounded-2xl border px-2 text-center text-sm font-semibold has-focus-visible:ring-2 has-focus-visible:ring-ring", p === priority ? (p === "critical" ? "border-red-600 bg-red-50 text-red-700" : "border-primary bg-primary/5 text-primary") : "border-border text-muted-foreground")}>
            <input type="radio" name="priority" value={p} checked={p === priority} onChange={() => setPriority(p)} className="sr-only" />{PRIORITY_HINT[p]}
          </label>))}</div></fieldset>
      {priority === "critical" && (
        <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm leading-6 font-medium text-red-800">
          شخص محتجز؟ اتصل بالدفاع المدني <a href="tel:998" className="underline">998</a>{phone && <> ثم بشركة الصيانة <a href={`tel:${phone}`} className="underline"><bdi dir="ltr">{phone}</bdi></a></>} فوراً، ثم أرسل البلاغ.
        </p>
      )}
      <div><label htmlFor="bd-d" className={lbl}>وصف المشكلة</label><textarea id="bd-d" required rows={3} maxLength={2000} value={description} onChange={(e) => setText(e.target.value)} placeholder="مثال: الباب لا يغلق في الدور الثاني" className={cn(fieldClassName, "h-auto py-3")} /></div>
      <Err text={err} />
      <Submit busy={busy} disabled={!elevatorId || !description.trim()}>إرسال البلاغ</Submit>
    </form>
  );
}

/** تحميل PDF مع رسالة الخطأ في الصفحة نفسها */
export function PortalDownload({ url, label }: { url: string; label: string }) {
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "تعذّر التحميل");
      const href = URL.createObjectURL(await res.blob()), a = document.createElement("a");
      a.href = href; a.download = fileNameFromHeader(res.headers.get("content-disposition"), "document.pdf"); a.click();
      setTimeout(() => URL.revokeObjectURL(href), 60_000);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  return <Button type="button" variant="outline" size="lg" disabled={busy} onClick={() => void go()} className="h-11 rounded-full px-5 font-semibold">{busy ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Download data-icon="inline-start" />}{busy ? "جارٍ التجهيز…" : label}</Button>;
}
