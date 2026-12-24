"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FileWarning, Loader2 } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Textarea } from "./ui/textarea";

const MAX = 2000;
const errorOf = async (res: Response, fallback: string) => ((await res.json().catch(() => ({}))) as { error?: string }).error ?? fallback;

/**
 * إصدار خطاب إخلاء مسؤولية عن رفض الصيانة: مصعد أو أكثر (بأرقامها التسلسلية) ووصف الأعطال.
 * الحفظ أولاً في أرشيف العقد، ثم يُولَّد الـ PDF ويُفتح للطباعة. إن تعذّر التوليد يبقى الخطاب محفوظاً وتظهر رسالة السبب نفسه.
 * نافذة المعاينة تُفتح فور الضغط (قبل انتظار الخادم) فلا يمنعها مانع النوافذ المنبثقة.
 */
export function DisclaimerDialog({ rootId, elevators }: { rootId: string; elevators: { id: string; serial: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [defects, setDefects] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const ready = picked.length > 0 && defects.trim().length >= 3;
  const all = picked.length === elevators.length;

  function reset() { setPicked(elevators.length === 1 ? [elevators[0].id] : []); setDefects(""); setErr(null); setBlockedUrl(null); }
  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setErr(null); setBlockedUrl(null);
    const win = window.open("", "_blank");
    // 1) الحفظ في الأرشيف
    let pdfUrl: string;
    try {
      const res = await fetch(`/api/contracts/${rootId}/disclaimers`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ elevatorIds: picked, defects }) });
      if (!res.ok) throw new Error(await errorOf(res, "تعذّر حفظ الخطاب"));
      pdfUrl = (await res.json()).pdfUrl;
      router.refresh();   // يظهر في ملفات العقد فوراً
    } catch (x) { win?.close(); setErr((x as Error).message); setBusy(false); return; }
    // 2) توليد الـ PDF وفتحه
    try {
      const res = await fetch(`${pdfUrl}&inline=1`);
      if (!res.ok) throw new Error(await errorOf(res, "تعذّر توليد ملف PDF"));
      const url = URL.createObjectURL(await res.blob());
      if (win) { win.location.href = url; setOpen(false); reset(); }
      else setBlockedUrl(url);
    } catch (x) {
      win?.close();
      setErr(`حُفظ الخطاب في أرشيف العقد، لكن تعذّر توليد PDF: ${(x as Error).message}`);
    } finally { setBusy(false); }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => { reset(); setOpen(true); }}>
        <FileWarning data-icon="inline-start" />إصدار إخلاء مسؤولية
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent dir="rtl" className="gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={busy}>
          <DialogHeader className="px-6 pt-6 pb-4">
            <DialogTitle className="text-xl font-bold">إصدار خطاب إخلاء مسؤولية</DialogTitle>
            <DialogDescription>سيتم إنشاء الخطاب بصيغة PDF وحفظه تلقائياً في أرشيف وثائق العقد.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="space-y-5 px-6 pb-2">
              <fieldset disabled={busy}>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <legend className="text-sm font-medium">المصاعد</legend>
                  {elevators.length > 1 && (
                    <button type="button" className="text-sm font-medium text-muted-foreground hover:text-foreground"
                      onClick={() => setPicked(all ? [] : elevators.map((x) => x.id))}>{all ? "إلغاء الكل" : "الكل"}</button>
                  )}
                </div>
                <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                  {elevators.map((x) => (
                    <li key={x.id}>
                      <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3.5 py-2.5 hover:bg-secondary/40">
                        <input type="checkbox" className="size-4 shrink-0 accent-slate-900" checked={picked.includes(x.id)} onChange={(e) => toggle(x.id, e.target.checked)} />
                        <bdi dir="ltr" className="font-mono text-sm font-semibold text-foreground">{x.serial}</bdi>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
              <div>
                <label htmlFor="dc-defects" className="mb-1.5 block text-sm font-medium">الأعطال</label>
                <Textarea id="dc-defects" required rows={5} maxLength={MAX} disabled={busy} value={defects} onChange={(e) => setDefects(e.target.value)}
                  placeholder="مثال: تآكل حبال الجر، وتعطل قفل باب الدور الثالث." className="min-h-28 rounded-xl text-base md:text-sm" />
              </div>
              {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
              {blockedUrl && (
                <p role="status" className="text-sm text-muted-foreground">
                  منع المتصفح فتح نافذة جديدة. <a href={blockedUrl} target="_blank" rel="noreferrer" className="font-medium text-foreground underline">فتح الخطاب</a>
                </p>
              )}
            </DialogBody>
            <div className="px-6 pt-4 pb-6">
              <Button type="submit" disabled={!ready || busy} className="h-11 w-full rounded-lg bg-slate-900 text-base font-semibold text-white hover:bg-slate-800 focus-visible:ring-slate-900/30">
                {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الحفظ والإصدار…" : "حفظ وإصدار الخطاب"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
