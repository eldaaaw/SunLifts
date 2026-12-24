"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel, AlertDialogAction, Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogHeader, DialogBody, DialogFooter } from "./ui/dialog";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { dangerFieldClassName } from "./ui/field";
import { btn } from "./archive-ui";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}

type DialogProps = { open: boolean; onOpenChange: (open: boolean) => void; rootId: string; serial: string | null };

/** تأكيد إلغاء العقد (يبقى في الأرشيف بحالة «ملغي» ويخرج من القيم) أو إعادة تفعيله. يُفتح من زر أو من قائمة إجراءات */
export function CancelContractDialog({ open, onOpenChange, rootId, serial, cancelled }: DialogProps & { cancelled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function go() {
    setBusy(true); setErr(null);
    try { await call(`/api/tracking/${rootId}`, "PUT", { state: cancelled ? "active" : "cancelled" }); onOpenChange(false); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!busy) { onOpenChange(next); if (next) setErr(null); } }}>
      <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-md" onEscapeKeyDown={(e) => { if (busy) e.preventDefault(); }}>
        <DialogHeader className="pe-0"><AlertDialogTitle className="text-lg font-bold">{cancelled ? "إعادة تفعيل العقد؟" : "إلغاء العقد؟"}</AlertDialogTitle></DialogHeader>
        <DialogBody className="space-y-3">
          <AlertDialogDescription className="text-sm">
            {cancelled
              ? <>سيعود العقد <b dir="ltr">{serial ?? "(مسودة)"}</b> فعّالاً ويُحتسب في القيم والتنبيهات.</>
              : <>يبقى العقد <b dir="ltr">{serial ?? "(مسودة)"}</b> في الأرشيف بحالة «ملغي» ولا يُحتسب في القيم والتنبيهات، ويمكن إعادة تفعيله لاحقاً.</>}
          </AlertDialogDescription>
          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
        </DialogBody>
        <DialogFooter>
          <AlertDialogCancel asChild><button type="button" className={`${btn.secondary} min-h-[44px]`} disabled={busy}>تراجع</button></AlertDialogCancel>
          <AlertDialogAction asChild>
            <button type="button" className={`inline-flex min-h-[44px] items-center justify-center rounded-md px-3 text-sm font-bold text-white disabled:opacity-50 ${cancelled ? "bg-[var(--brand)]" : "bg-red-700"}`} disabled={busy} onClick={(e) => { e.preventDefault(); void go(); }}>
              {busy ? "جارٍ التنفيذ…" : cancelled ? "إعادة تفعيل" : "إلغاء العقد"}
            </button>
          </AlertDialogAction>
        </DialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CancelContractButton({ rootId, serial, cancelled, compact = false }: { rootId: string; serial: string | null; cancelled: boolean; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={compact ? btn.danger : btn.secondary}>{cancelled ? "إعادة تفعيل" : "إلغاء العقد"}</button>
      <CancelContractDialog open={open} onOpenChange={setOpen} rootId={rootId} serial={serial} cancelled={cancelled} />
    </>
  );
}

/**
 * حذف نهائي (للمدير فقط): سبب الحذف إلزامي، ثم الرقم السري (كلمة مرور حساب المدير) ويُتحقق منه في الخادم.
 * الزر معطّل حتى يُكتب الاثنان، وتبقى لقطة احتياطية بالسبب في قاعدة البيانات.
 */
export function DeleteContractDialog({ open, onOpenChange, rootId, serial, redirectTo, kind = "contract" }: DialogProps & { redirectTo?: string; kind?: "contract" | "quote" }) {
  const quote = kind === "quote";
  const router = useRouter();
  const [reason, setReason] = useState(""); const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const ready = reason.trim() !== "" && password !== "";
  async function go(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setErr(null);
    try { await call(`/api/${quote ? "quotes" : "contracts"}/${rootId}`, "DELETE", { reason, password }); onOpenChange(false); if (redirectTo) router.push(redirectTo); router.refresh(); }
    catch (x) { setErr((x as Error).message); setPassword(""); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) { onOpenChange(next); if (next) { setReason(""); setPassword(""); setErr(null); } } }}>
      <DialogContent dir="rtl" overlayClassName="bg-black/40 backdrop-blur-sm" closeDisabled={busy} onInteractOutside={(e) => e.preventDefault()}
        className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md">
        <DialogHeader className="px-6 pt-6 pb-4">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600"><Trash2 className="size-5" /></span>
            <DialogTitle className="text-xl font-bold">{quote ? "حذف عرض السعر نهائياً" : "حذف العقد نهائياً"}</DialogTitle>
          </div>
          <DialogDescription className="leading-6">
            {quote
              ? <>سيُحذف العرض <bdi dir="ltr" className="font-semibold text-foreground">{serial ?? "(مسودة)"}</bdi> وكل مراجعاته وحالته ومتابعة تنفيذه، ولا يظهر بعدها في أي قائمة. البلاغ أو الزيارة المرتبطة به تبقى ويُفك ربطها. إن رفضه العميل فقط فغيّر حالته إلى «مرفوض».</>
              : <>سيُحذف العقد <bdi dir="ltr" className="font-semibold text-foreground">{serial ?? "(مسودة)"}</bdi> وكل مراجعاته وحالته وعمولته، ولا يظهر بعدها في أي قائمة. إن أردت إيقافه فقط فاستخدم «إلغاء العقد».</>}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={go} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-5 px-6 pb-2">
            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor={`del-reason-${rootId}`}>سبب الحذف</label>
              <Textarea id={`del-reason-${rootId}`} required autoFocus maxLength={2000} rows={3} disabled={busy} value={reason} onChange={(e) => setReason(e.target.value)}
                placeholder={quote ? "مثال: عرض مكرر أُنشئ بالخطأ." : "مثال: عقد مكرر أُنشئ بالخطأ."}
                className="min-h-24 rounded-xl border-0 bg-secondary/20 px-3.5 py-3 text-base ring-1 ring-black/5 focus-visible:border-0 focus-visible:ring-2 focus-visible:ring-red-500/30 md:text-base" />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium" htmlFor={`del-pw-${rootId}`}>أدخل الرقم السري لتأكيد الحذف</label>
              <input id={`del-pw-${rootId}`} type="password" autoComplete="current-password" required dir="ltr" disabled={busy}
                aria-invalid={err ? true : undefined} aria-describedby={err ? `del-err-${rootId}` : undefined}
                className={`${dangerFieldClassName} text-right`} value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {err && <p id={`del-err-${rootId}`} role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="flex shrink-0 flex-col gap-2 px-6 pt-3 pb-6">
            <Button type="submit" disabled={!ready || busy} className="h-11 w-full rounded-xl bg-destructive text-base font-bold text-white hover:bg-destructive/90 disabled:bg-destructive/40">
              {busy ? "جارٍ الحذف…" : "تأكيد الحذف"}
            </Button>
            <DialogClose asChild><Button type="button" variant="secondary" disabled={busy} className="h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></DialogClose>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteContractButton({ rootId, serial, compact = false, redirectTo }: { rootId: string; serial: string | null; compact?: boolean; redirectTo?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={btn.danger} onClick={() => setOpen(true)}>{compact ? "حذف" : "حذف العقد نهائياً"}</button>
      <DeleteContractDialog open={open} onOpenChange={setOpen} rootId={rootId} serial={serial} redirectTo={redirectTo} />
    </>
  );
}
