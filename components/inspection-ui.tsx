"use client";
import { Camera, Loader2, X } from "lucide-react";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MAX_PHOTOS, PHOTO_CAPTION_HINTS } from "@/lib/inspection-types";

/* ---------- الصور: تُصغَّر في المتصفح (حتى 1600px) قبل الرفع ---------- */
export async function shrink(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("تعذّر قراءة الصورة")); im.src = url; });
    const max = 1600, k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("تعذّر معالجة الصورة"))), "image/jpeg", 0.82));
  } finally { URL.revokeObjectURL(url); }
}

/** صور الموقع: شبكة مصغّرات مربعة بأسلوب iOS، وآخرها مربع «إضافة» (اختيار عدة صور حتى الحد الأقصى) */
export function Photos({ id, photos, canEdit }: { id: string; photos: { id: string; caption: string }[]; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<string | null>(null);
  // التعليقات المحرَّرة فقط؛ وغيرها يُقرأ من الصورة نفسها (فالصور الجديدة بعد التحديث تظهر بتعليقها بلا مزامنة)
  const [edited, setCaps] = useState<Record<string, string>>({});
  const caps: Record<string, string> = { ...Object.fromEntries(photos.map((p) => [p.id, p.caption])), ...edited };
  const input = useRef<HTMLInputElement>(null);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setMsg(null);
    // لا يُرسل أكثر مما يتسع له الحد، فتظهر رسالة واضحة بدل أخطاء متتالية من الخادم
    const room = MAX_PHOTOS - photos.length;
    const list = Array.from(files).slice(0, room);
    let done = 0; const errs: string[] = files.length > room ? [`تجاوزت الحد (${MAX_PHOTOS} صورة)، رُفع ما يتسع فقط`] : [];
    for (const f of list) {
      try {
        const blob = await shrink(f);
        const fd = new FormData(); fd.append("file", new File([blob], "photo.jpg", { type: "image/jpeg" }));
        const res = await fetch(`/api/inspections/${id}/photos`, { method: "POST", body: fd });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(j.error ?? "تعذّر الرفع");
        done++;
      } catch (e) { errs.push(`${f.name}: ${(e as Error).message}`); }
    }
    if (input.current) input.current.value = "";
    setMsg(errs.length ? errs.join(" | ") : `رُفعت ${done} صورة.`);
    setBusy(false); router.refresh();
  }
  async function remove(pid: string) {
    if (!window.confirm("حذف هذه الصورة؟")) return;
    const res = await fetch(`/api/inspection-photos/${pid}`, { method: "DELETE" });
    if (!res.ok) { setMsg((await res.json().catch(() => ({}))).error ?? "تعذّر الحذف"); return; }
    router.refresh();
  }
  async function saveCaption(p: { id: string; caption: string }) {
    const text = (caps[p.id] ?? "").trim();
    if (text === p.caption) return;
    const res = await fetch(`/api/inspection-photos/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ caption: text }) });
    if (!res.ok) { setMsg((await res.json().catch(() => ({}))).error ?? "تعذّر حفظ التعليق"); return; }
    router.refresh();
  }
  const full = photos.length >= MAX_PHOTOS;
  return (
    <section aria-labelledby={`ph-${id}`} className="rounded-3xl bg-white p-4 shadow-[0_2px_10px_rgba(0,0,0,0.04)] ring-1 ring-black/5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={`ph-${id}`} className="text-[15px] font-semibold">صور الموقع</h2>
        <span className="text-xs tabular-nums text-muted-foreground">{photos.length} / {MAX_PHOTOS}</span>
      </div>
      <datalist id="photo-captions">{PHOTO_CAPTION_HINTS.map((h) => <option key={h} value={h} />)}</datalist>
      {photos.length === 0 && !canEdit ? <p className="mt-2 text-sm text-muted-foreground">لا توجد صور.</p> : (
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((p) => (
            <li key={p.id} className="min-w-0">
              <div className="relative aspect-square overflow-hidden rounded-xl bg-secondary">
                <a href={`/api/inspection-photos/${p.id}`} target="_blank" rel="noreferrer" className="block size-full">
                  <img src={`/api/inspection-photos/${p.id}`} alt={p.caption || "صورة الموقع"} loading="lazy" className="size-full object-cover" />
                </a>
                {canEdit && (
                  <button type="button" onClick={() => remove(p.id)} aria-label={`حذف الصورة${p.caption ? `: ${p.caption}` : ""}`}
                    className="press-feedback absolute start-1.5 top-1.5 flex size-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm after:absolute after:-inset-2 after:content-['']">
                    <X aria-hidden="true" className="size-4" />
                  </button>
                )}
              </div>
              <input list="photo-captions" aria-label="تعليق الصورة" placeholder="تعليق" maxLength={120} disabled={!canEdit}
                className="mt-1.5 h-8 w-full min-w-0 rounded-lg border-0 bg-secondary/60 px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                value={caps[p.id] ?? ""} onChange={(e) => setCaps((c) => ({ ...c, [p.id]: e.target.value }))} onBlur={() => saveCaption(p)} />
            </li>
          ))}
          {canEdit && !full && (
            <li>
              {/* الحقل داخل المربع: التركيز بلوحة المفاتيح يظهر حلقة على المربع كله */}
              <label className={`press-feedback flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-primary/30 bg-primary/5 text-xs font-semibold text-primary focus-within:ring-2 focus-within:ring-primary/40 hover:bg-primary/10 ${busy ? "pointer-events-none opacity-60" : ""}`}>
                <input ref={input} type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={(e) => upload(e.target.files)} />
                {busy ? <Loader2 aria-hidden="true" className="size-6 animate-spin" /> : <Camera aria-hidden="true" className="size-6" />}
                {busy ? "جارٍ الرفع…" : "إضافة صور"}
              </label>
            </li>
          )}
        </ul>
      )}
      {msg && <p role="status" className="mt-2 text-sm">{msg}</p>}
      <p className="mt-2 text-xs text-muted-foreground">تُصغَّر الصور قبل الرفع. التعليق يُحفظ عند الخروج من خانته ويظهر في التقرير.</p>
    </section>
  );
}
