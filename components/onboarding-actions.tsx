"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, EyeOff, Eye } from "lucide-react";

const post = (action: string) => fetch("/api/onboarding", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
const pill = "press-feedback inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-foreground shadow-sm ring-1 ring-black/5 hover:bg-secondary disabled:opacity-60";

/** ينسخ رابط الدخول بالرمز (أصل الموقع من المتصفح) ويسجّل الخطوة */
export function CopyLoginLink({ code }: { code: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className={pill} disabled={busy} onClick={async () => {
      setBusy(true);
      const link = `${window.location.origin}/login?c=${encodeURIComponent(code)}`;
      try {
        await navigator.clipboard.writeText(link);
        toast.success("نُسخ رابط الدخول. أرسله لموظفيك");
        await post("link-shared");
        router.refresh();
      } catch { toast.error(`تعذّر النسخ. الرابط: ${link}`); } finally { setBusy(false); }
    }}>
      <Copy aria-hidden="true" className="size-4" />نسخ رابط الدخول
    </button>
  );
}

/** إخفاء بطاقة أول تشغيل من الرئيسية (أو إظهارها) */
export function OnboardingVisibility({ dismissed }: { dismissed: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className={pill} disabled={busy} onClick={async () => {
      setBusy(true);
      try { await post(dismissed ? "restore" : "dismiss"); router.refresh(); } finally { setBusy(false); }
    }}>
      {dismissed ? <><Eye aria-hidden="true" className="size-4" />إظهار في الرئيسية</> : <><EyeOff aria-hidden="true" className="size-4" />إخفاء من الرئيسية</>}
    </button>
  );
}
