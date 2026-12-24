"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter, DialogClose } from "./ui/dialog";
import { btn, ui } from "./archive-ui";
import { CircleCheck, Clock } from "lucide-react";
import { Button } from "./ui/button";
import { Select } from "./ui/select";
import { Switch } from "./ui/switch";
import { fieldClassName } from "./ui/field";
import { InstallmentsFields } from "./installments-fields";

import { CONTRACT_STATES, PAYMENT_LABEL, STATE_LABEL, type ContractState, type Tracking } from "@/lib/tracking-labels";

const lbl = "mb-1.5 block text-sm font-medium";

/**
 * تحديث حالة العقد (فعّال/انتظار/ملغي) وملاحظة السداد وتاريخ التذكير وخطة الدفعات والزيارات الدورية، في أي وقت حتى بعد اعتماد العقد.
 * حالة السداد نفسها لا تُحرَّر هنا: تُحسب من السجل المالي (المطالبات والتحصيلات، والمسدَّد خارج النظام).
 */
export function TrackingEditor({ rootId, initial, canPay = true, canCancel = true, canConfigure = false }: { rootId: string; initial: Tracking; canPay?: boolean; canCancel?: boolean; canConfigure?: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<ContractState>(initial.state);
  const [note, setNote] = useState(initial.paymentNote);
  const [remind, setRemind] = useState(initial.remindOn);
  const [visits, setVisits] = useState(initial.periodicVisits);
  const [plan, setPlan] = useState(initial.installmentsTotal);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [saved, setSaved] = useState(false);
  const pay = initial.paymentStatus;

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null); setSaved(false);
    try {
      // نرسل ما تغيّر فقط، فلا يُرفض الطلب لصلاحية حقل لم يلمسه المستخدم
      const body: Record<string, string | boolean | number> = {};
      if (canCancel && state !== initial.state) body.state = state;
      if (canConfigure && visits !== initial.periodicVisits) body.periodicVisits = visits;
      if (canPay) {
        if (note !== initial.paymentNote) body.paymentNote = note;
        if (remind !== initial.remindOn) body.remindOn = remind;
        if (plan === 1) throw new Error("الدفعات من 2 فأكثر");
        if (plan !== initial.installmentsTotal) body.installmentsTotal = plan;
      }
      if (Object.keys(body).length === 0) { setSaved(true); return; }
      const res = await fetch(`/api/tracking/${rootId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر الحفظ");
      setSaved(true); router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={lbl} htmlFor={`ts-${rootId}`}>حالة العقد</label>
          <Select id={`ts-${rootId}`} disabled={!canCancel} value={state} onChange={(e) => { setState(e.target.value as ContractState); setSaved(false); }}>
            {CONTRACT_STATES.map((s) => <option key={s} value={s}>{STATE_LABEL[s]}</option>)}
          </Select>
        </div>
        <div>
          <span className={lbl}>حالة السداد</span>
          <p className="flex min-h-11 items-center rounded-xl bg-secondary/40 px-3.5 text-sm">
            <span className="font-medium">{PAYMENT_LABEL[pay]}</span>
            <span className="ms-2 text-xs text-muted-foreground">تُحسب من المطالبات والتحصيلات</span>
          </p>
        </div>
        <InstallmentsFields idPrefix={`ti-${rootId}`} total={plan} billable={initial.balance?.billable ?? 0} covered={initial.balance ? initial.installmentsPaid : null}
          disabled={!canPay} onChange={(total) => { setPlan(total); setSaved(false); }} />
        {pay !== "paid" && (
          <div>
            <label className={lbl} htmlFor={`tr-${rootId}`}>تذكير السداد في <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
            <input id={`tr-${rootId}`} type="date" className={fieldClassName} disabled={!canPay} value={remind} onChange={(e) => { setRemind(e.target.value); setSaved(false); }} />
          </div>
        )}
        <div className={pay !== "paid" ? "" : "sm:col-span-2"}>
          <label className={lbl} htmlFor={`tn-${rootId}`}>ملاحظة السداد</label>
          <input id={`tn-${rootId}`} maxLength={500} className={fieldClassName} disabled={!canPay} value={note} placeholder="مثال: سيُسدَّد على دفعتين" onChange={(e) => { setNote(e.target.value); setSaved(false); }} />
        </div>
        <div className="flex items-start justify-between gap-4 rounded-2xl bg-secondary/40 px-4 py-3 sm:col-span-2">
          <div className="min-w-0">
            <label className="block text-sm font-medium" htmlFor={`tv-${rootId}`}>يتطلب زيارات دورية (إعداد داخلي فقط)</label>
            <p id={`tv-hint-${rootId}`} className="mt-1 text-xs text-muted-foreground">إذا تم التعطيل، فلن يتم جدولة أي زيارات صيانة لهذا العقد، وسيقتصر على رفع المعاملات.</p>
          </div>
          <Switch id={`tv-${rootId}`} aria-describedby={`tv-hint-${rootId}`} disabled={!canConfigure} checked={visits} onCheckedChange={(v) => { setVisits(v); setSaved(false); }} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {err && <p role="alert" className="me-auto text-sm text-red-700">{err}</p>}
        {saved && <p role="status" className="me-auto text-sm font-medium text-green-700">تم حفظ الحالة.</p>}
        <Button type="submit" disabled={busy || (!canPay && !canCancel && !canConfigure)} className="min-h-11 rounded-xl px-6 font-semibold">{busy ? "جارٍ الحفظ…" : "حفظ"}</Button>
      </div>
    </form>
  );
}

/**
 * رفع المعاملة في الدفاع المدني: يسجّل التاريخ ورقم المعاملة، ويبدأ تذكير كل 5 أيام ما دام العقد غير مسدَّد. التحذير من عدم السداد لا يمنع الرفع.
 * البطاقة صف واحد: الحالة بأيقونتها في البداية، والإجراء في النهاية بمحاذاتها رأسياً.
 */
export function CivilDefensePanel({ rootId, initial, unpaid, canPay }: { rootId: string; initial: Tracking; unpaid: boolean; canPay: boolean }) {
  const router = useRouter();
  const filed = Boolean(initial.cdFiledAt);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(() => initial.cdFiledAt || new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10));
  const [ref, setRef] = useState(initial.cdRef); const [note, setNote] = useState(initial.cdNote);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);

  async function put(body: Record<string, string>, close = true) {
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/tracking/${rootId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر الحفظ");
      if (close) setOpen(false);
      router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <section aria-labelledby={`cd-h-${rootId}`} className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5">
        <div className="flex min-w-0 items-center gap-3.5">
          <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-full ${filed ? "bg-green-50 text-green-600" : "bg-amber-50 text-amber-600"}`}>
            {filed ? <CircleCheck className="size-5" strokeWidth={1.75} /> : <Clock className="size-5" strokeWidth={1.75} />}
          </span>
          <div className="min-w-0">
            <h2 id={`cd-h-${rootId}`} className="text-lg font-bold leading-tight">معاملة الدفاع المدني</h2>
            {filed ? (
              <p className="mt-0.5 text-sm text-muted-foreground">
                رُفعت في <bdi dir="ltr" className="font-semibold tabular-nums text-foreground">{initial.cdFiledAt.replaceAll("-", "/")}</bdi>
                {initial.cdRef && <> · رقم المعاملة <bdi dir="ltr" className="font-semibold text-foreground">{initial.cdRef}</bdi></>}
                {initial.cdNote && <> · {initial.cdNote}</>}
                {unpaid && <> · يتكرر التذكير كل 5 أيام حتى يُسدَّد العقد</>}
              </p>
            ) : <p className="mt-0.5 text-sm text-muted-foreground">لم تُرفع المعاملة بعد</p>}
          </div>
        </div>
        {canPay && (
          <DialogTrigger asChild>
            {/* إجراء نغمي خفيف بدل زر أزرق ممتلئ؛ بعرض البطاقة على الجوال */}
            <Button type="button" variant="ghost" className={`min-h-11 w-full shrink-0 rounded-xl py-3 font-medium sm:w-auto sm:rounded-full sm:px-5 sm:font-semibold ${filed ? "bg-secondary/70 text-foreground hover:bg-secondary" : "bg-primary/10 text-primary hover:bg-primary/15"}`}>
              {filed ? "تعديل بيانات الرفع" : "رفع المعاملة في الدفاع المدني"}
            </Button>
          </DialogTrigger>
        )}
        <DialogContent dir="rtl" className="sm:max-w-md" closeDisabled={busy}>
          <DialogHeader>
            <DialogTitle className="text-lg font-bold">رفع المعاملة في الدفاع المدني</DialogTitle>
            <DialogDescription>سجّل تاريخ الرفع ورقم المعاملة وملاحظاتها.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <form id={`civil-defense-${rootId}`} className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!busy) void put({ cdFiledAt: date, cdRef: ref, cdNote: note, cdAckAt: "" }); }}>
              {unpaid && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">تنبيه: العقد غير مسدَّد. يمكنك المتابعة، وسيصلك تذكير كل 5 أيام حتى السداد.</p>}
              <div><label htmlFor={`cdd-${rootId}`} className={ui.label}>تاريخ الرفع</label><input id={`cdd-${rootId}`} type="date" className={ui.field} value={date} onChange={(e) => setDate(e.target.value)} required /></div>
              <div><label htmlFor={`cdr-${rootId}`} className={ui.label}>رقم المعاملة (اختياري)</label><input id={`cdr-${rootId}`} className={ui.field} dir="ltr" maxLength={100} value={ref} onChange={(e) => setRef(e.target.value)} /></div>
              <div><label htmlFor={`cdn-${rootId}`} className={ui.label}>ملاحظة (اختياري)</label><input id={`cdn-${rootId}`} className={ui.field} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
              {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
            </form>
          </DialogBody>
              <DialogFooter className="sm:justify-between">
                <div>{filed && <button type="button" className={btn.danger} disabled={busy} onClick={() => { if (window.confirm("إلغاء تسجيل رفع المعاملة؟ سيتوقف التذكير.")) put({ cdFiledAt: "" }); }}>إلغاء الرفع</button>}</div>
                <div className="flex gap-2"><DialogClose asChild><button type="button" className={`${btn.secondary} min-h-[44px]`} disabled={busy}>إغلاق</button></DialogClose><button type="submit" form={`civil-defense-${rootId}`} className={btn.primary} disabled={busy}>{busy ? "جارٍ الحفظ…" : "تسجيل الرفع"}</button></div>
              </DialogFooter>
        </DialogContent>
      </section>
    </Dialog>
  );
}
