"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { neutralFieldClassName } from "@/components/ui/field";
import { SLOT, type BrandSlot, type SlotStatus } from "@/lib/brand-slots";

/**
 * «ملفات المنشأة» (الإدارة، للمدير): الشعاران والورق الرسمي والتوقيعان والختم والأيقونة.
 * صور JPG أو PNG أو WebP فقط (لا SVG)، ويتحقق الخادم من المحتوى والحجم والأبعاد. استبدال أو إزالة توقيع أو ختم قائم يتطلب كلمة مرورك.
 */
type Pending = { slot: BrandSlot; kind: "upload"; file: File } | { slot: BrandSlot; kind: "remove" };
const SOURCE: Record<SlotStatus["source"], { text: string; cls: string }> = {
  uploaded: { text: "مرفوع", cls: "bg-green-50 text-green-800 ring-green-200" },
  none: { text: "غير مضبوط", cls: "bg-slate-50 text-slate-600 ring-slate-200" },
};
const kb = (n: number | null) => (n == null ? "" : `${Math.max(1, Math.round(n / 1024))} ك.ب`);

export function BrandAssetsForm({ initial }: { initial: SlotStatus[] }) {
  const router = useRouter();
  const [slots, setSlots] = useState(initial);
  const [pending, setPending] = useState<Pending | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<BrandSlot | null>(null);
  const inputs = useRef<Partial<Record<BrandSlot, HTMLInputElement | null>>>({});

  async function run(p: Pending, pw?: string) {
    setBusy(p.slot);
    try {
      let res: Response;
      if (p.kind === "upload") {
        const fd = new FormData(); fd.set("file", p.file); if (pw) fd.set("password", pw);
        res = await fetch(`/api/admin/brand/${p.slot}`, { method: "PUT", body: fd });
      } else {
        res = await fetch(`/api/admin/brand/${p.slot}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر الحفظ");
      setSlots(j.slots); setPending(null); setPassword("");
      toast.success(p.kind === "upload" ? `رُفع: ${SLOT[p.slot].label}` : `أُزيل: ${SLOT[p.slot].label}`);
      router.refresh();
    } catch (x) { toast.error((x as Error).message); } finally { setBusy(null); }
  }
  // توقيع أو ختم قائم: كلمة المرور أولاً؛ غير ذلك ينفَّذ مباشرة
  function start(p: Pending) {
    const cur = slots.find((s) => s.slot === p.slot);
    if (SLOT[p.slot].sensitive && cur?.url) { setPending(p); setPassword(""); } else void run(p);
  }

  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {slots.map((s) => {
        const spec = SLOT[s.slot], src = SOURCE[s.source], here = pending?.slot === s.slot;
        return (
          <li key={s.slot} className="flex flex-col gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold">{spec.label}</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">{spec.hint}</p>
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${src.cls}`}>{src.text}</span>
            </div>
            <div className="flex h-28 items-center justify-center rounded-xl bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:16px_16px] ring-1 ring-black/5">
              {/* eslint-disable-next-line @next/next/no-img-element -- معاينة الملف كما هو (رابط داخلي) */}
              {s.url ? <img src={s.url} alt={spec.label} className="max-h-24 max-w-full object-contain" /> : <span className="text-xs text-muted-foreground">لا يوجد ملف</span>}
            </div>
            <input ref={(el) => { inputs.current[s.slot] = el; }} type="file" accept={spec.mimes.join(",")} className="sr-only" aria-label={`ملف ${spec.label}`}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) start({ slot: s.slot, kind: "upload", file: f }); }} />
            {here ? (
              <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void run(pending!, password); }}>
                <label htmlFor={`pw-${s.slot}`} className="block text-xs font-medium">
                  كلمة مرورك لتأكيد {pending!.kind === "upload" ? "استبدال" : "إزالة"} {spec.label}
                </label>
                <input id={`pw-${s.slot}`} type="password" autoComplete="current-password" required autoFocus className={neutralFieldClassName} value={password} onChange={(e) => setPassword(e.target.value)} />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPending(null)}>إلغاء</Button>
                  <Button type="submit" size="sm" disabled={busy === s.slot}>تأكيد</Button>
                </div>
              </form>
            ) : (
              <div className="mt-auto flex items-center justify-between gap-2">
                <span className="text-xs tabular-nums text-muted-foreground">{kb(s.size)}</span>
                <div className="flex gap-2">
                  {s.url && <Button type="button" variant="ghost" size="sm" disabled={busy !== null} onClick={() => start({ slot: s.slot, kind: "remove" })}>إزالة</Button>}
                  <Button type="button" size="sm" disabled={busy !== null} onClick={() => inputs.current[s.slot]?.click()}>
                    {busy === s.slot ? "جارٍ الرفع…" : s.url ? "استبدال" : "رفع"}
                  </Button>
                </div>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
