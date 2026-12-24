"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, LoaderCircle } from "lucide-react";

/** اختيار السنة: يحدّث اللوحة فور التغيير (بلا زر «عرض»)، ويبقى في الرابط ليُحفظ ويُشارك */
export function YearSelect({ year, years }: { year: number; years: number[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  return (
    <label className={`relative flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-secondary/50 ps-3.5 pe-9 transition-[background-color,box-shadow] hover:bg-secondary has-[select:focus-visible]:bg-white has-[select:focus-visible]:ring-2 has-[select:focus-visible]:ring-primary/30 ${pending ? "opacity-70" : ""}`}>
      <span className="text-sm text-muted-foreground">السنة</span>
      <select
        aria-label="سنة ملخص الأعمال"
        value={year}
        onChange={(e) => {
          const s = new URLSearchParams(sp.toString());
          s.set("year", e.target.value);
          startTransition(() => router.push(`${pathname}?${s.toString()}`, { scroll: false }));
        }}
        className="absolute inset-0 cursor-pointer appearance-none rounded-xl opacity-0"
      >
        {years.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
      <span aria-hidden="true" className="font-semibold tabular-nums">{year}</span>
      {pending
        ? <LoaderCircle aria-hidden="true" className="pointer-events-none absolute end-3 size-4 animate-spin text-muted-foreground motion-reduce:animate-none" />
        : <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-3 size-4 text-muted-foreground" />}
    </label>
  );
}
