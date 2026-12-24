"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Copy, Link2, Loader2, MonitorPlay, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

async function link(rotate: boolean): Promise<{ url: string; code: string }> {
  const res = await fetch("/api/admin/tv-link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rotate }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
  return { url: `${window.location.origin}${j.path}`, code: j.code };
}

/** شاشة المكتب: نسخ رابطها (برمزه القصير) لفتحه على التلفاز، وعرض الرمز لكتابته باليد، وتبديله لإبطال رابط قديم */
export function TvLinkCard({ code: initialCode }: { code: string | null }) {
  const [busy, setBusy] = useState<"copy" | "rotate" | "refresh" | null>(null);
  // «تحديث الشاشة الآن»: أمر فوري للشاشات المتصلة؛ الأيقونة تدور ثانية بعد الإرسال إشارةً إلى وصوله
  async function refreshScreens() {
    setBusy("refresh");
    try {
      const res = await fetch("/api/admin/tv-refresh", { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
      if (j.connected > 0) toast.success(j.connected === 1 ? "أُرسل التحديث إلى الشاشة" : `أُرسل التحديث إلى ${j.connected} شاشات`);
      else toast.success("أُرسل أمر التحديث", { description: "لا شاشة متصلة الآن؛ ستتحدث الشاشة خلال دقيقة من اتصالها." });
      await new Promise((r) => setTimeout(r, 1000));
    } catch (x) { toast.error((x as Error).message); }
    finally { setBusy(null); }
  }
  const [code, setCode] = useState(initialCode);
  async function run(rotate: boolean) {
    if (rotate && !confirm("سيتوقف الرابط الحالي على كل الشاشات فوراً، ويلزم فتح الرابط الجديد عليها. متابعة؟")) return;
    setBusy(rotate ? "rotate" : "copy");
    try {
      const { url, code: c } = await link(rotate);
      setCode(c);
      await navigator.clipboard.writeText(url);
      toast.success(rotate ? "أُنشئ رابط جديد ونُسخ" : "نُسخ رابط شاشة المكتب", { description: "افتحه في متصفح التلفاز. لا يتطلب تسجيل دخول." });
    } catch (x) { toast.error(x instanceof Error && x.name !== "NotAllowedError" ? x.message : "تعذّر النسخ. اسمح للمتصفح بالوصول إلى الحافظة."); }
    finally { setBusy(null); }
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
      <div className="flex min-w-0 items-center gap-4">
        <span aria-hidden="true" className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><MonitorPlay className="size-6" /></span>
        <div className="min-w-0">
          <p className="font-bold">شاشة المكتب</p>
          <p className="text-sm text-muted-foreground">لوحة جدارية للتلفاز تتحدث كل دقيقة: البلاغات والزيارات والمعاينات، بلا أرقام مالية. تُفتح بالرابط دون تسجيل دخول.</p>
          {code && (
            <p className="mt-1.5 text-sm text-muted-foreground">
              الرمز: <bdi dir="ltr" className="font-mono text-base font-bold tracking-[0.2em] text-foreground">{code}</bdi>
              <span className="ms-2">· الرابط: <bdi dir="ltr" className="font-mono">/tv/board?k={code}</bdi></span>
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="ghost" className="h-10 rounded-xl text-muted-foreground" disabled={!!busy} onClick={() => run(true)}>
          {/* أيقونة الرابط (لا الأسهم الدائرية) فلا يلتبس بـ«تحديث الشاشة الآن»: هذا يُبطل الرابط الحالي */}
          {busy === "rotate" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Link2 data-icon="inline-start" />}رابط جديد
        </Button>
        <Button type="button" variant="outline" size="sm" className="h-10 rounded-xl" disabled={!!busy} onClick={() => void refreshScreens()}>
          <RefreshCw data-icon="inline-start" className={busy === "refresh" ? "animate-spin motion-reduce:animate-none" : undefined} />تحديث الشاشة الآن
        </Button>
        <Button type="button" size="action" disabled={!!busy} onClick={() => run(false)}>
          {busy === "copy" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Copy data-icon="inline-start" />}نسخ رابط شاشة المكتب
        </Button>
      </div>
    </div>
  );
}
