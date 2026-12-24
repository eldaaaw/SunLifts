"use client";

import { useEffect, useState } from "react";
import { Loader2, MapPin, Search, X } from "lucide-react";
import { VISIT_LABEL, type VisitSearchGroup } from "@/lib/visit-types";
import { fieldClassName } from "@/components/ui/field";
import { cn } from "cn";

/**
 * بحث الزيارات بالموقع: يكتب الفني اسم المبنى أو الحي أو العميل أو رقم العقد، فتظهر زيارات ذلك الموقع
 * (المتأخرة وأقرب القادمة وآخر زيارة منجزة) وزر الخرائط، بلا تقليب في أشهر التقويم.
 */
export function VisitSearch({ today, onOpen }: { today: string; onOpen: (visitId: string) => void }) {
  const [q, setQ] = useState("");
  const [res, setRes] = useState<{ q: string; groups: VisitSearchGroup[]; error: string } | null>(null);
  const term = q.trim();
  const active = term.length >= 2;

  useEffect(() => {
    if (!active) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/visits/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? "تعذّر البحث"); return j; })
        .then((j) => setRes({ q: term, groups: j.groups ?? [], error: "" }))
        .catch((e) => { if (!ctrl.signal.aborted) setRes({ q: term, groups: [], error: (e as Error).message }); });
    }, 250);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [term, active]);

  const loading = active && res?.q !== term;
  const groups = active && res?.q === term ? res.groups : [];

  return (
    <section aria-label="بحث الزيارات بالموقع" className="space-y-3">
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 right-4 size-5 -translate-y-1/2 text-muted-foreground" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search" autoComplete="off"
          aria-label="ابحث عن موقع" placeholder="ابحث باسم المبنى أو الحي أو العميل أو رقم العقد…"
          className={cn(fieldClassName, "h-12 rounded-2xl pr-12 pl-12 text-base [&::-webkit-search-cancel-button]:hidden")} />
        {q && (
          <button type="button" aria-label="مسح البحث" onClick={() => setQ("")}
            className="press-feedback absolute top-1/2 left-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary">
            {loading ? <Loader2 className="size-4 animate-spin" /> : <X className="size-4" />}
          </button>
        )}
      </div>
      {active && !loading && (
        <div aria-live="polite">
          {res?.error ? <p role="alert" className="px-1 text-sm text-red-700">{res.error}</p>
            : groups.length === 0 ? <p className="rounded-3xl bg-card px-4 py-6 text-center text-sm text-muted-foreground ring-1 ring-inset ring-border">لا يوجد موقع بهذا الاسم في الزيارات.</p>
            : (
              <ul className="space-y-3">
                {groups.map((g) => (
                  <li key={g.rootId} className="overflow-hidden rounded-3xl bg-card ring-1 ring-inset ring-border">
                    <div className="flex items-center gap-3 border-b border-border/60 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{g.title}</p>
                        <p className="truncate text-xs text-muted-foreground">{g.subtitle}{g.serial && <> · <bdi dir="ltr" className="tabular-nums">{g.serial}</bdi></>}</p>
                      </div>
                      {g.mapUrl && (
                        <a href={g.mapUrl} target="_blank" rel="noreferrer"
                          className="press-feedback inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-sky-50 px-4 text-sm font-semibold text-sky-700 hover:bg-sky-100">
                          <MapPin aria-hidden="true" className="size-4" />الخرائط
                        </a>
                      )}
                    </div>
                    <ul className="divide-y divide-border/60">
                      {g.visits.map((v) => {
                        const late = v.date < today;
                        return (
                          <li key={v.id}>
                            <button type="button" onClick={() => onOpen(v.id)} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start hover:bg-sky-50">
                              <span className="text-sm">{late ? <span className="font-medium text-amber-700">متأخرة</span> : v.date === today ? <span className="font-medium text-sky-700">اليوم</span> : "قادمة"}
                                <span className="text-muted-foreground"> · {VISIT_LABEL[v.status]}</span></span>
                              <time dir="ltr" className="shrink-0 text-sm tabular-nums">{v.date}</time>
                            </button>
                          </li>
                        );
                      })}
                      {g.visits.length === 0 && <li className="px-4 py-2.5 text-sm text-muted-foreground">لا زيارات قادمة لهذا الموقع.</li>}
                      {g.lastDone && (
                        <li>
                          <button type="button" onClick={() => onOpen(g.lastDone!.id)} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start text-muted-foreground hover:bg-sky-50">
                            <span className="text-sm">آخر زيارة منجزة · {VISIT_LABEL[g.lastDone.status]}</span>
                            <time dir="ltr" className="shrink-0 text-sm tabular-nums">{g.lastDone.date}</time>
                          </button>
                        </li>
                      )}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </section>
  );
}
