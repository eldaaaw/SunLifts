"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** زر مؤقت: يثبّت لكل عقد مستورد يوم زيارة موزّعاً على الشهر وينقل زياراته القادمة إليه (lib/visit-redistribution.ts) */
export function RedistributeVisitsButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const pre = await fetch("/api/admin/redistribute-visits");
      const p = await pre.json().catch(() => ({}));
      if (!pre.ok) throw new Error(p.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
      if (!p.contracts) { toast.info("لا عقود مستوردة تحتاج إعادة توزيع"); router.refresh(); return; }
      if (!confirm(`سيُثبَّت يوم زيارة لـ ${p.contracts} عقداً مستورداً موزّعاً على أيام الشهر، وتُنقل ${p.visits} زيارة قادمة إليه. متابعة؟`)) return;
      const res = await fetch("/api/admin/redistribute-visits", { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
      toast.success("تم إعادة توزيع زيارات الاستيراد بنجاح وتثبيت أيامها");
      router.refresh();
    } catch (x) { toast.error((x as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <Button type="button" variant="outline" size="sm" className="text-amber-600 border-amber-200" disabled={busy} onClick={() => void run()}>
      {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}إعادة توزيع زيارات الاستيراد
    </Button>
  );
}
