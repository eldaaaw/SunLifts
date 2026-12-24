"use client";

import { useEffect, useState, useTransition, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select } from "@/components/ui/select";
import { SearchBar } from "@/components/ui/search-bar";

/**
 * بحث فوري (بعد توقف الكتابة) ومرشّح المندوب لقائمة المعاينات. يُكتب في رابط الصفحة فيُصفّي الخادم،
 * ويبقى الرابط قابلاً للحفظ والمشاركة؛ الحالة والعرض الحاليان يبقيان، والترقيم يعود للصفحة الأولى.
 */
export function InspectionToolbar({ agents, action }: { agents?: { id: string; name: string }[]; action?: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  const urlQ = sp.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  // مزامنة مع الرابط إن تغيّر من خارج الكتابة، دون مقاطعة كتابة جارية
  const [seenQ, setSeenQ] = useState(urlQ);
  const [pushedQ, setPushedQ] = useState(urlQ);
  if (urlQ !== seenQ) { setSeenQ(urlQ); if (urlQ !== pushedQ) { setQ(urlQ); setPushedQ(urlQ); } }

  const go = (mutate: (s: URLSearchParams) => void) => {
    const s = new URLSearchParams(sp.toString());
    mutate(s); s.delete("page");
    const str = s.toString();
    startTransition(() => router.replace(str ? `${pathname}?${str}` : pathname, { scroll: false }));
  };

  useEffect(() => {
    const next = q.trim();
    if (next === urlQ) return;
    const t = setTimeout(() => {
      setPushedQ(next);
      const s = new URLSearchParams(sp.toString());
      if (next) s.set("q", next); else s.delete("q");
      s.delete("page");
      const str = s.toString();
      startTransition(() => router.replace(str ? `${pathname}?${str}` : pathname, { scroll: false }));
    }, 350);
    return () => clearTimeout(t);
  }, [q, urlQ, sp, pathname, router]);

  return (
    // صف موحّد في كل القوائم: البحث، ثم المرشّح، ثم الإجراء الأساسي
    // على الجوال: البحث ومرشّح المندوب في سطر واحد (المرشّح بعرض صغير)
    <div className="flex items-center gap-2 md:flex-wrap md:gap-3">
      <SearchBar className="min-w-0 flex-1 md:min-w-[12rem]" label="بحث في المعاينات بالرقم أو العميل أو الموقع أو المعاين أو الجوال" placeholder="ابحث في المعاينات"
        value={q} onChange={setQ} pending={pending} onSubmit={() => { setPushedQ(q.trim()); go((s) => (q.trim() ? s.set("q", q.trim()) : s.delete("q"))); }} />
      {agents && (
        <div className="w-32 shrink-0 sm:w-52">
          <label htmlFor="insp-agent" className="sr-only">المندوب</label>
          <Select id="insp-agent" className="h-11 rounded-full border-0 bg-secondary/50 ps-4 ring-1 ring-inset ring-black/[0.04] hover:bg-secondary/70 focus-visible:ring-2 focus-visible:ring-primary/30"
            value={sp.get("agent") ?? ""} onChange={(e) => go((s) => (e.target.value ? s.set("agent", e.target.value) : s.delete("agent")))}>
            <option value="">كل المناديب</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </div>
      )}
      {action}
    </div>
  );
}
