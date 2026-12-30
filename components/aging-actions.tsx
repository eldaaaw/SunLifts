"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FileDown, Loader2, MessageSquarePlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { fieldClassName } from "./ui/field";
import { DatePicker } from "./date-picker";
import { pmFetch } from "./pm-client";
import { fileNameFromHeader } from "@/lib/file-name";
import { slashDate } from "@/lib/dates";
import type { Followup } from "@/lib/aging-types";

/** إجراءات سطر أعمار الذمم: كشف حساب العميل PDF، ومتابعات التحصيل */
export function AgingActions({ rootId, clientId, clientName, serial, today }: { rootId: string; clientId: string; clientName: string; serial: string; today: string }) {
  const [pdf, setPdf] = useState(false);
  const [open, setOpen] = useState(false);
  // fetch لا رابط مباشر: رفض الخادم (بيانات بنك ناقصة) يظهر رسالة لا صفحة JSON
  async function statement() {
    setPdf(true);
    try {
      const res = await fetch(`/api/finance/statement/${clientId}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "تعذّر إنشاء الكشف");
      const url = URL.createObjectURL(await res.blob()), a = document.createElement("a");
      a.href = url; a.download = fileNameFromHeader(res.headers.get("Content-Disposition"), "statement.pdf"); a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) { toast.error((e as Error).message); } finally { setPdf(false); }
  }
  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" className="min-h-11 px-2.5" onClick={() => setOpen(true)}><MessageSquarePlus data-icon="inline-start" />متابعة</Button>
      <Button variant="ghost" className="min-h-11 px-2.5" disabled={pdf} aria-label={`كشف حساب ${clientName}`} onClick={() => void statement()}>{pdf ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <FileDown data-icon="inline-start" />}كشف حساب</Button>
      <Dialog open={open} onOpenChange={setOpen}>{open && <Followups rootId={rootId} clientName={clientName} serial={serial} today={today} onDone={() => setOpen(false)} />}</Dialog>
    </div>
  );
}

function Followups({ rootId, clientName, serial, today, onDone }: { rootId: string; clientName: string; serial: string; today: string; onDone: () => void }) {
  const router = useRouter();
  const [list, setList] = useState<Followup[] | null>(null);
  const [note, setNote] = useState("");
  const [nextOn, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    pmFetch<{ followups: Followup[] }>(`/api/finance/followups/${rootId}`, "GET").then((r) => { if (live) setList(r.followups); }, (e) => { if (live) { setList([]); setErr((e as Error).message); } });
    return () => { live = false; };
  }, [rootId]);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await pmFetch(`/api/finance/followups/${rootId}`, "POST", { note, nextOn: nextOn || null }); toast.success("حُفظت المتابعة"); onDone(); router.refresh(); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <DialogContent dir="rtl" closeDisabled={busy} className="sm:max-w-lg"
      onEscapeKeyDown={(e) => { if (busy || document.activeElement?.getAttribute("aria-expanded") === "true") e.preventDefault(); }}>
      <DialogHeader>
        <DialogTitle>متابعة التحصيل</DialogTitle>
        <DialogDescription>{clientName} · <bdi dir="ltr">{serial}</bdi></DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="contents">
        <DialogBody className="-mx-1 space-y-4 px-1">
          <div><label htmlFor="fu-note" className="mb-1.5 block text-sm font-semibold">الملاحظة</label>
            <textarea id="fu-note" required rows={3} maxLength={1000} className={`${fieldClassName} h-auto resize-y py-2.5`} value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثال: وعد بالتحويل نهاية الأسبوع" /></div>
          <div><label htmlFor="fu-next" className="mb-1.5 block text-sm font-semibold">موعد المتابعة القادمة (اختياري)</label><DatePicker id="fu-next" value={nextOn} onChange={setNext} min={today} /></div>
          {err && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
          {list === null ? <p role="status" className="text-sm text-muted-foreground">جارٍ تحميل المتابعات السابقة…</p> : list.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold">المتابعات السابقة</h3>
              <ul className="divide-y divide-border/40">
                {list.map((f) => (
                  <li key={f.id} className="py-2 text-sm">
                    <p className="whitespace-pre-wrap">{f.note}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground"><bdi dir="ltr" className="tabular-nums">{slashDate(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date(f.at)))}</bdi>{f.by && ` · ${f.by}`}{f.nextOn && <> · المتابعة القادمة <bdi dir="ltr" className="tabular-nums">{slashDate(f.nextOn)}</bdi></>}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </DialogBody>
        <DialogFooter><Button type="submit" size="lg" disabled={busy} className="w-full rounded-xl px-6 text-base font-bold sm:w-auto">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}حفظ المتابعة</Button></DialogFooter>
      </form>
    </DialogContent>
  );
}
