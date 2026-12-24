"use client";
import { useState } from "react";
import { toast } from "sonner";
import { Eye, Loader2, Printer } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

const errorOf = async (res: Response, fallback: string) => ((await res.json().catch(() => ({}))) as { error?: string }).error ?? fallback;
const stickersWord = (n: number) => (n === 1 ? "ستيكر واحد" : n === 2 ? "ستيكران" : n <= 10 ? `${n} ستيكرات` : `${n} ستيكراً`);

/**
 * طباعة ستيكرات المصاعد (A5، ستيكر لكل مصعد): كل المصاعد مختارة افتراضياً.
 * «طباعة» يرسلها من السيرفر إلى طابعة الستيكرات مباشرة؛ «معاينة PDF» يفتح الملف نفسه للتحقق أو الطباعة من جهاز آخر.
 * نافذة المعاينة تُفتح فور الضغط (قبل انتظار الخادم) فلا يمنعها مانع النوافذ المنبثقة.
 */
export function StickerPrintDialog({ rootId, elevators }: { rootId: string; elevators: { id: string; serial: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<"print" | "preview" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [blockedUrl, setBlockedUrl] = useState<string | null>(null);
  const all = picked.length === elevators.length;
  const toggle = (id: string, on: boolean) => setPicked((p) => (on ? [...p, id] : p.filter((x) => x !== id)));
  // بترتيب المصاعد في العقد لا بترتيب النقر
  const ordered = () => elevators.filter((e) => picked.includes(e.id)).map((e) => e.id);

  async function print() {
    if (!picked.length || busy) return;
    setBusy("print"); setErr(null); setBlockedUrl(null);
    try {
      const res = await fetch(`/api/contracts/${rootId}/stickers/print`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ elevatorIds: ordered() }) });
      if (!res.ok) throw new Error(await errorOf(res, "تعذّرت الطباعة"));
      const j = await res.json();
      toast.success(`أُرسل ${stickersWord(j.count)} إلى الطابعة`);
      setOpen(false);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(null); }
  }

  async function preview() {
    if (!picked.length || busy) return;
    setBusy("preview"); setErr(null); setBlockedUrl(null);
    const win = window.open("", "_blank");
    try {
      const res = await fetch(`/api/contracts/${rootId}/stickers/pdf?inline=1&ids=${ordered().join(",")}`);
      if (!res.ok) throw new Error(await errorOf(res, "تعذّر توليد ملف PDF"));
      const url = URL.createObjectURL(await res.blob());
      if (win) win.location.href = url; else setBlockedUrl(url);
    } catch (x) { win?.close(); setErr((x as Error).message); } finally { setBusy(null); }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => { setPicked(elevators.map((e) => e.id)); setErr(null); setBlockedUrl(null); setOpen(true); }}>
        <Printer data-icon="inline-start" />طباعة الستيكرات
      </Button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <DialogContent dir="rtl" className="gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={!!busy}>
          <DialogHeader className="px-6 pt-6 pb-4">
            <DialogTitle className="text-xl font-bold">طباعة ستيكرات المصاعد</DialogTitle>
            <DialogDescription>ستيكر بمقاس A5 لكل مصعد، يُطبع مباشرة على طابعة الستيكرات.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4 px-6 pb-2">
            <fieldset disabled={!!busy}>
              <div className="mb-2 flex items-center justify-between gap-3">
                <legend className="text-sm font-medium">المصاعد</legend>
                {elevators.length > 1 && (
                  <button type="button" className="text-sm font-medium text-muted-foreground hover:text-foreground"
                    onClick={() => setPicked(all ? [] : elevators.map((x) => x.id))}>{all ? "إلغاء الكل" : "الكل"}</button>
                )}
              </div>
              <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-xl border border-border">
                {elevators.map((x) => (
                  <li key={x.id}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3.5 py-2.5 hover:bg-secondary/40">
                      <input type="checkbox" className="size-4 shrink-0 accent-slate-900" checked={picked.includes(x.id)} onChange={(e) => toggle(x.id, e.target.checked)} />
                      <bdi dir="ltr" className="font-mono text-sm font-semibold text-foreground">{x.serial}</bdi>
                      <span className="truncate text-sm text-muted-foreground">{x.name}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
            {blockedUrl && (
              <p role="status" className="text-sm text-muted-foreground">
                منع المتصفح فتح نافذة جديدة. <a href={blockedUrl} target="_blank" rel="noreferrer" className="font-medium text-foreground underline">فتح الملف</a>
              </p>
            )}
          </DialogBody>
          <div className="flex flex-col gap-2 px-6 pt-4 pb-6">
            <Button type="button" onClick={print} disabled={!picked.length || !!busy} className="h-11 w-full rounded-lg bg-slate-900 text-base font-semibold text-white hover:bg-slate-800 focus-visible:ring-slate-900/30">
              {busy === "print" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Printer data-icon="inline-start" />}
              {busy === "print" ? "جارٍ الإرسال إلى الطابعة…" : picked.length ? `طباعة ${stickersWord(picked.length)}` : "اختر مصعداً"}
            </Button>
            <Button type="button" variant="outline" onClick={preview} disabled={!picked.length || !!busy} className="h-11 w-full rounded-lg text-base">
              {busy === "preview" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Eye data-icon="inline-start" />}
              {busy === "preview" ? "جارٍ تجهيز المعاينة…" : "معاينة PDF"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
