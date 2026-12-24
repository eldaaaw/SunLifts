"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Info, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { BuildingElevators } from "@/lib/assets";
import type { ContractState } from "@/lib/tracking-labels";
import { ElevatorDetailsSheet, type SheetSpecs } from "./elevator-details-sheet";
import { DisclaimerDialog } from "./disclaimer-dialog";
import { StickerPrintDialog } from "./sticker-print-dialog";
import { ElevatorDetailsPrompt } from "./elevator-details-prompt";

export const elevatorsWord = (n: number) => (n === 0 ? "بلا مصاعد" : n === 1 ? "مصعد واحد" : n === 2 ? "مصعدان" : n <= 10 ? `${n} مصاعد` : `${n} مصعداً`);
// حالة المصعد التشغيلية تتبع حالة عقده (لا تُسجَّل حالة لكل مصعد على حدة)
const ELEVATOR_STATE: Record<ContractState, { dot: string; label: string }> = {
  active: { dot: "bg-green-500", label: "تحت الصيانة" },
  pending: { dot: "bg-amber-500", label: "بانتظار التفعيل" },
  cancelled: { dot: "bg-red-500", label: "خارج الصيانة" },
};
/** مواصفات العقد (نصه): تُكمل ما لا يُسجَّل في سجل المصعد (الوقفات والحمولة والأبواب)، وتُستعمل حين يخلو السجل من النوع أو الأدوار */
export type ContractSpecs = SheetSpecs;

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر الحفظ");
  return json;
}

/**
 * المصاعد المشمولة: بطاقة لكل مصعد مرتبط بالعقد (contract_elevators_link، الحقيقة التشغيلية) بحالته ومواصفاته.
 * تُسجَّل وتُكمَّل تلقائياً عند الاعتماد بعدد العقد (reconcileContractElevators، ترحيل 059)؛ «اختيار المصاعد» يبدّلها بالعدد نفسه
 * بالضبط، ويُطلب حين لا يُعرف أيها المقصود. declared = عدد المصاعد في أحدث مراجعة للعقد.
 * المصعد البديل (needsDetails) يُعرض عليه طلب إكمال بياناته (اختياري) لمن يملك ذلك (canFill).
 */
export function ContractBuildings({ rootId, linked, options, canEdit, canEditNotes, canDisclaim, clientHref, declared, state, specs, className, initialElevator, canFill = false, reviews = [] }: {
  rootId: string; linked: BuildingElevators[]; options: BuildingElevators[]; canEdit: boolean; canEditNotes: boolean;
  /** إصدار خطاب إخلاء مسؤولية عن رفض الصيانة لأحد المصاعد */
  canDisclaim: boolean; clientHref?: string;
  declared: { count: number; location: string }; state: ContractState; specs: ContractSpecs; className?: string;
  /** ?elevator= في الرابط (رمز QR على ستيكر المصعد): تُفتح نافذة هذا المصعد مباشرة */
  initialElevator?: string;
  canFill?: boolean;
  /** بنود المراجعة المفتوحة لهذا العقد (elevator_reconciliation) */
  reviews?: { id: number; label: string; detail: string }[];
}) {
  const [opened, setOpened] = useState<{ id: string; serial: string } | null>(() => {
    const e = initialElevator ? linked.flatMap((b) => b.elevators).find((x) => x.id === initialElevator) : undefined;
    return e ? { id: e.id, serial: e.serial } : null;
  });
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const total = linked.reduce((t, b) => t + b.elevators.length, 0);
  const linkedIds = linked.flatMap((b) => b.elevators.map((e) => e.id));
  const available = options.reduce((t, b) => t + b.elevators.length, 0);
  const changed = [...picked].sort().join() !== [...linkedIds].sort().join();
  // الاختيار بعدد العقد بالضبط (والخادم يفرضه أيضاً)
  const exact = declared.count <= 0 || picked.length === declared.count;
  const openPicker = () => { setPicked(linkedIds); setErr(null); setOpen(true); };

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await call(`/api/contracts/${rootId}/elevators`, "PUT", { elevatorIds: picked }); toast.success("حُفظت مصاعد العقد"); setOpen(false); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const toggle = (ids: string[], on: boolean) => setPicked((p) => (on ? [...new Set([...p, ...ids])] : p.filter((x) => !ids.includes(x))));

  return (
    <section aria-labelledby="cb-h" className={className}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="cb-h" className="text-lg font-bold text-foreground">المصاعد المشمولة <span className="font-medium tabular-nums text-muted-foreground">({total})</span></h2>
        {(total > 0 || (canEdit && available > 0)) && (
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && available > 0 && <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={openPicker}>اختيار المصاعد</Button>}
            {total > 0 && <StickerPrintDialog rootId={rootId} elevators={linked.flatMap((b) => b.elevators.map((e) => ({ id: e.id, serial: e.serial, name: linked.length > 1 ? `${b.name} — ${e.name}` : e.name })))} />}
            {total > 0 && canDisclaim && <DisclaimerDialog rootId={rootId} elevators={linked.flatMap((b) => b.elevators.map((e) => ({ id: e.id, serial: e.serial })))} />}
          </div>
        )}
      </div>
      {reviews.map((r) => (
        <p key={r.id} role="note" className="mt-4 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">
          <b>تحتاج مراجعة: {r.label}.</b> {r.detail}
        </p>
      ))}

      {linked.length > 0 ? (
        <>
          {linked.map((b) => (
            <div key={b.id}>
              {/* اسم المبنى يُذكر فقط حين يشمل العقد أكثر من مبنى */}
              {linked.length > 1 && <h3 className="mt-6 text-sm font-medium text-muted-foreground">{b.name}</h3>}
              <ul aria-label={`مصاعد ${b.name}`} className={`grid grid-cols-1 gap-4 md:grid-cols-2 ${linked.length > 1 ? "mt-3" : "mt-6"}`}>
                {b.elevators.map((e) => {
                  const st = ELEVATOR_STATE[state];
                  const rows: [string, string][] = [
                    ["النوع", e.type || specs.type],
                    ["عدد الوقفات", specs.stops],
                    ["الحمولة", specs.capacity],
                  ];
                  return (
                    <li key={e.id}>
                      {/* البطاقة كلها زر يفتح نافذة المصعد (البيانات والزيارات والبلاغات والعروض والملاحظات) */}
                      <button type="button" onClick={() => setOpened({ id: e.id, serial: e.serial })} aria-haspopup="dialog"
                        className="w-full cursor-pointer rounded-2xl border border-slate-100 bg-slate-50/50 p-5 text-start transition-all hover:border-slate-300 hover:shadow-sm focus-visible:border-slate-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100">
                        <span className="mb-4 flex items-center justify-between gap-3">
                          {/* الرقم التسلسلي هو اسم المصعد في البطاقة (لا «مصعد 1» بجواره) */}
                          <bdi dir="ltr" className="truncate font-mono text-lg font-bold text-foreground">{e.serial}</bdi>
                          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                            {e.needsDetails && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-900 ring-1 ring-amber-200">بيانات ناقصة</span>}
                            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${st.dot}`} />{st.label}
                          </span>
                        </span>
                        <span className="grid grid-cols-3 gap-x-2 text-sm">
                          {rows.map(([label, value]) => (
                            <span key={label} className="min-w-0 space-y-1">
                              <span className="block text-xs text-muted-foreground">{label}</span>
                              <span className="block truncate font-semibold text-foreground" title={value?.trim() || undefined}>{value?.trim() || "—"}</span>
                            </span>
                          ))}
                        </span>
                      </button>
                      {canFill && e.needsDetails && <ElevatorDetailsPrompt elevator={{ id: e.id, serial: e.serial, type: e.type ?? "", floors: e.floors, plateSerial: e.plateSerial }} />}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {/* العدد في العقد والمرتبط يجب أن يتطابقا: الاختلاف يُذكر بوضوح مع طريق إصلاحه */}
          {declared.count > 0 && declared.count !== total && (
            <p className="mt-4 flex items-start gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200">
              <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>العقد يذكر {elevatorsWord(declared.count)} والمرتبط به {elevatorsWord(total)}.{" "}
                {canEdit && available > 0 ? <button type="button" className="font-medium underline-offset-4 hover:underline" onClick={openPicker}>اختر {elevatorsWord(declared.count)}</button> : "يُصلحها من يعدّل العقود."}</span>
            </p>
          )}
        </>
      ) : (
        // يُسجَّل كل عقد معتمد تلقائياً؛ يبقى بلا ربط في حالتين فقط تُشرحان هنا بسطر واحد
        <p className="mt-3 text-sm text-muted-foreground">
          {declared.count === 0
            ? "لا يذكر العقد عدد المصاعد."
            : <>تُسجَّل مصاعد العقد ({elevatorsWord(declared.count)}) وتُربط عند اعتماده، أو اختر المشمولة الآن من مصاعد العميل المسجلة.</>}
          {" "}
          {canEdit && available > 0
            ? <button type="button" className="font-medium text-primary hover:underline" onClick={openPicker}>اختيار المصاعد</button>
            : clientHref ? <a href={clientHref} className="font-medium text-primary hover:underline">ملف العميل</a> : null}
        </p>
      )}

      {opened && (
        <ElevatorDetailsSheet key={opened.id} open onOpenChange={(o) => { if (!o) setOpened(null); }} elevatorId={opened.id} serial={opened.serial} rootId={rootId}
          status={ELEVATOR_STATE[state]} specs={specs} canEditNotes={canEditNotes} />
      )}

      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent dir="rtl" className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={busy}>
          <DialogHeader className="px-6 pt-6 pb-4">
            <DialogTitle className="text-xl font-bold">ربط مصاعد</DialogTitle>
            <DialogDescription>
              {declared.count > 0 ? <>اختر {elevatorsWord(declared.count)} بالضبط كما في العقد. لتغيير العدد عدّل العقد بمراجعة جديدة.</> : "اختر مصاعد العميل التي يشملها هذا العقد."}
            </DialogDescription>
          </DialogHeader>
          <form className="flex min-h-0 flex-1 flex-col" onSubmit={save}>
            <DialogBody className="space-y-4 px-6 pb-2">
              {options.filter((b) => b.elevators.length > 0).map((b) => {
                const ids = b.elevators.map((e) => e.id);
                const all = ids.every((id) => picked.includes(id));
                return (
                  <section key={b.id} aria-label={b.name}>
                    <div className="mb-1.5 flex items-center justify-between gap-3 px-1">
                      <h3 className="truncate text-sm font-semibold text-foreground">{b.name}</h3>
                      <button type="button" disabled={busy} onClick={() => toggle(ids, !all)} className="shrink-0 text-sm font-medium text-primary hover:underline">{all ? "إلغاء الكل" : "الكل"}</button>
                    </div>
                    <ul className="divide-y divide-black/5 overflow-hidden rounded-2xl bg-secondary/40">
                      {b.elevators.map((e) => {
                        const on = picked.includes(e.id);
                        return (
                          <li key={e.id}>
                            <button type="button" role="checkbox" aria-checked={on} onClick={() => toggle([e.id], !on)} disabled={busy}
                              className="flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-start transition-colors hover:bg-black/[0.03] focus-visible:bg-black/[0.03] focus-visible:outline-none disabled:opacity-60">
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-foreground">{e.name}</span>
                                {(e.type || e.floors) && <span className="block text-xs text-muted-foreground">{[e.type, e.floors && `${e.floors} أدوار`].filter(Boolean).join(" · ")}</span>}
                              </span>
                              <span aria-hidden="true" className={`flex size-6 shrink-0 items-center justify-center rounded-full ${on ? "bg-primary text-primary-foreground" : "ring-1 ring-black/15"}`}>
                                {on && <Check className="size-4" strokeWidth={2.5} />}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
              {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
            </DialogBody>
            <div className="px-6 pt-4 pb-6">
              {!exact && <p role="status" className="mb-2 text-center text-sm text-amber-800">المختار {picked.length} من {declared.count}</p>}
              <Button type="submit" disabled={busy || !changed || !exact} className="h-11 w-full rounded-xl text-base font-bold">
                {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الحفظ…" : `حفظ (${picked.length}${declared.count > 0 ? ` من ${declared.count}` : ""})`}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
