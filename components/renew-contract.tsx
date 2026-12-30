"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { pmFetch } from "./pm-client";
import { FREQUENCY_LABEL, type PmFrequency } from "@/lib/pm-types";
import type { RenewalOptions } from "@/lib/renewal-types";

/**
 * تجديد العقد بضغطة: تُنشأ المسودة وتُفتح مباشرة. ولا تظهر نافذة إلا إن كان على العقد جداول صيانة وقائية تُختار،
 * أو جدول شهري على مبانيه يتداخل مع زياراته الشهرية.
 */
export function useRenewContract() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ docId: string; options: RenewalOptions } | null>(null);
  async function create(docId: string, pmScheduleIds: string[]) {
    const r = await pmFetch<{ id: string; existing: boolean }>(`/api/documents/${docId}/renew`, "POST", { pmScheduleIds });
    if (r.existing && pmScheduleIds.length) toast.info("للعقد تجديد قائم ففُتح كما هو، ولم تُنسخ إليه الجداول.");
    router.push(`/documents/${r.id}${r.existing ? "" : "/edit"}`);
  }
  async function start(docId: string) {
    setBusy(docId);
    try {
      const options = await pmFetch<RenewalOptions>(`/api/documents/${docId}/renew`, "GET");
      if (options.existingId) router.push(`/documents/${options.existingId}`);
      else if (options.schedules.length || options.siteOverlaps.length) { setAsk({ docId, options }); setBusy(null); }
      else await create(docId, []);
    } catch (e) { toast.error((e as Error).message); setBusy(null); }
  }
  const dialog = (
    <Dialog open={ask !== null} onOpenChange={(o) => { if (!o) setAsk(null); }}>
      {ask && <RenewDialog key={ask.docId} options={ask.options} create={(ids) => create(ask.docId, ids)} />}
    </Dialog>
  );
  return { start, busy, dialog };
}

function RenewDialog({ options: o, create }: { options: RenewalOptions; create: (ids: string[]) => Promise<void> }) {
  // الشهري المتداخل مع /visits غير مختار ابتداءً: نقله يعني زيارتين كل شهر
  const [picked, setPicked] = useState<string[]>(o.canCopySchedules ? o.schedules.filter((s) => !s.overlaps).map((s) => s.id) : []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const overlapping = o.schedules.some((s) => s.overlaps && picked.includes(s.id));
  async function submit() {
    setBusy(true); setErr(null);
    try { await create(picked); } catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <DialogContent dir="rtl" closeDisabled={busy} className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>تجديد العقد</DialogTitle>
        <DialogDescription>تُنشأ مسودة بمدة تبدأ بعد نهاية العقد الحالي، بالعميل والمباني والمصاعد والأسعار نفسها.</DialogDescription>
      </DialogHeader>
      <DialogBody className="-mx-1 space-y-4 px-1">
        {o.schedules.length > 0 && (o.canCopySchedules ? (
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-semibold">جداول الصيانة الوقائية التي تستمر في العقد الجديد</legend>
            {o.schedules.map((s) => (
              <label key={s.id} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-xl bg-secondary/50 px-3 py-2.5">
                <input type="checkbox" className="mt-1 size-4 shrink-0" checked={picked.includes(s.id)} disabled={busy}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.id] : p.filter((x) => x !== s.id)))} />
                <span className="min-w-0 text-sm">
                  <span className="font-semibold">{s.title}</span>
                  <span className="text-muted-foreground"> · {FREQUENCY_LABEL[s.frequency as PmFrequency]}{s.assignedName && ` · ${s.assignedName}`}</span>
                  {s.overlaps && <span className="mt-0.5 block text-amber-800">يتكرر مع زيارات العقد الشهرية</span>}
                </span>
              </label>
            ))}
            <p className="text-xs leading-relaxed text-muted-foreground">تبدأ زياراتها بعد اعتماد العقد الجديد. وجداول العقد الحالي تكمل حتى نهايته.</p>
          </fieldset>
        ) : <p className="rounded-xl bg-secondary/50 px-3 py-2 text-sm">على العقد جداول صيانة وقائية لا تنتقل مع التجديد. اطلب ممن يدير الزيارات إضافتها بعد اعتماد العقد الجديد.</p>)}
        {(overlapping || o.siteOverlaps.length > 0) && (
          <div role="status" className="rounded-xl bg-amber-50 px-3 py-2 text-sm leading-relaxed text-amber-900">
            <p className="font-semibold">زيارتان كل شهر للمصاعد نفسها</p>
            {overlapping && <p>الجدول الشهري المختار يتكرر مع الزيارات التي ينشئها العقد تلقائياً في «الزيارات الدورية». ألغِ اختياره لتفادي ذلك.</p>}
            {o.siteOverlaps.length > 0 && <p>على مباني العقد جدول شهري مستمر: {o.siteOverlaps.map((s) => s.title).join("، ")}. أوقفه من «الصيانة الوقائية»، أو أوقف الزيارات الدورية في المسودة.</p>}
          </div>
        )}
        {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      </DialogBody>
      <DialogFooter><Button size="lg" disabled={busy} onClick={() => void submit()} className="w-full rounded-xl px-6 text-base font-bold sm:w-auto">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}إنشاء مسودة التجديد</Button></DialogFooter>
    </DialogContent>
  );
}
