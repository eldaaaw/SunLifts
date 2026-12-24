"use client";
import { useState, type FormEvent, type ReactNode } from "react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { neutralFieldClassName } from "./ui/field";

/** خطأ من الخادم مع رمزه: 401 = كلمة المرور لم تعد صحيحة، 429 = قفل المحاولات (يعود إلى خطوة كلمة المرور) */
export class ConfirmError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** طلب JSON يرمي ConfirmError برسالة الخادم */
export async function confirmFetch(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  // الخادم يسميها «الرقم السري» في بقية النوافذ؛ هنا «كلمة المرور» كما في نص النافذة (401 قد تعني أيضاً انتهاء الجلسة فتبقى رسالتها)
  const msg = json.error === "الرقم السري غير صحيح" ? "كلمة المرور غير صحيحة." : json.error;
  if (!res.ok) throw new ConfirmError(msg ?? "تعذّر تنفيذ العملية", res.status);
  return json;
}

// الأزرار: الأساسي داكن محايد، والإلغاء شفاف
const PRIMARY = "h-11 w-full rounded-xl bg-slate-900 text-base font-semibold text-primary-foreground hover:bg-slate-800 focus-visible:ring-slate-900/30";
const CANCEL = "h-11 w-full rounded-xl text-base font-medium";

/**
 * تأكيد الهوية بخطوتين في نافذة واحدة:
 *  1) كلمة مرور حساب المستخدم الحالي (يُتحقق منها في الخادم: /api/auth/verify-password)
 *  2) حقول التعديل (children) وزر «حفظ» الذي يستدعي onSave(password)؛ الخادم يتحقق منها من جديد مع الحفظ.
 * الصلاحية تبقى من دور المستخدم (الخادم يرفض من لا يملكها)؛ كلمة المرور تؤكد أن صاحب الحساب هو من يعدّل.
 * كلمة المرور تبقى في ذاكرة النافذة فقط وتُمسح عند إغلاقها.
 */
export function IdentityConfirmDialog({ open, onOpenChange, action, title, canSave = true, onSave, children }: {
  open: boolean; onOpenChange: (open: boolean) => void;
  /** اسم الإجراء في سجل العمليات (contract.internal-name …) */
  action: string;
  /** عنوان خطوة التعديل */
  title: string;
  canSave?: boolean;
  /** يحفظ بكلمة المرور التي أُدخلت؛ يرمي ConfirmError عند الفشل */
  onSave: (password: string) => Promise<void>;
  children: ReactNode;
}) {
  const [step, setStep] = useState<"password" | "edit">("password");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  function reset() { setStep("password"); setPassword(""); setErr(null); }

  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true); setErr(null);
    try { await confirmFetch("/api/auth/verify-password", "POST", { password, action }); setStep("edit"); }
    catch (x) { setErr((x as Error).message); setPassword(""); }
    finally { setBusy(false); }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canSave || busy) return;
    setBusy(true); setErr(null);
    try { await onSave(password); onOpenChange(false); reset(); }
    catch (x) {
      setErr((x as Error).message);
      if (x instanceof ConfirmError && (x.status === 401 || x.status === 429)) { setStep("password"); setPassword(""); }
    } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (busy) return; onOpenChange(next); if (!next) reset(); }}>
      <DialogContent dir="rtl" overlayClassName="bg-black/30 backdrop-blur-sm" closeDisabled={busy}
        className="gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-sm">
        {/* المفتاح يعيد تركيب المحتوى عند تغيّر الخطوة فيتحرك بلطف (ويُلغى مع تقليل الحركة) */}
        <div key={step} className="animate-in fade-in-0 slide-in-from-bottom-2 duration-200 motion-reduce:animate-none">
          {step === "password" ? (
            <form onSubmit={verify} className="p-6">
              <DialogHeader className="items-center gap-1.5 px-10 text-center">
                <DialogTitle className="text-lg font-semibold">تأكيد الهوية</DialogTitle>
                <DialogDescription className="leading-6">الرجاء إدخال كلمة المرور الخاصة بحسابك لإجراء هذا التعديل.</DialogDescription>
              </DialogHeader>
              <label htmlFor="confirm-password" className="sr-only">كلمة المرور</label>
              <input id="confirm-password" type="password" autoComplete="current-password" autoFocus dir="ltr" maxLength={200}
                disabled={busy} value={password} onChange={(e) => setPassword(e.target.value)}
                aria-invalid={err ? true : undefined} aria-describedby={err ? "confirm-password-err" : undefined}
                className={`${neutralFieldClassName} mt-5 text-right`} />
              {err && <p id="confirm-password-err" role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
              <div className="mt-5 flex flex-col gap-2">
                <Button type="submit" disabled={!password || busy} className={PRIMARY}>{busy ? "جارٍ التحقق…" : "متابعة"}</Button>
                <DialogClose asChild><Button type="button" variant="ghost" disabled={busy} className={CANCEL}>إلغاء</Button></DialogClose>
              </div>
            </form>
          ) : (
            <form onSubmit={save} className="p-6">
              <DialogHeader className="gap-1.5">
                <DialogTitle className="text-lg font-semibold">{title}</DialogTitle>
                <DialogDescription>تم تأكيد هويتك. يُحفظ التعديل مباشرة دون مراجعة جديدة.</DialogDescription>
              </DialogHeader>
              <div className="mt-5">{children}</div>
              {err && <p role="alert" className="mt-2 text-sm text-red-700">{err}</p>}
              <div className="mt-5 flex flex-col gap-2">
                <Button type="submit" disabled={!canSave || busy} className={PRIMARY}>{busy ? "جارٍ الحفظ…" : "حفظ"}</Button>
                <DialogClose asChild><Button type="button" variant="ghost" disabled={busy} className={CANCEL}>إلغاء</Button></DialogClose>
              </div>
            </form>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
