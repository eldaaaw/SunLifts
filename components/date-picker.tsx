"use client";
import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Calendar } from "./ui/calendar";
import { neutralFieldClassName } from "./ui/field";
import { slashDate } from "@/lib/dates";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (v: string) => new Date(`${v}T00:00:00`);

/** منتقي تاريخ (Popover + Calendar): القيمة نص YYYY-MM-DD، ويُعرض بصيغة التطبيق 2026/11/15. min يمنع ما قبله */
export function DatePicker({ id, value, onChange, min, placeholder = "اختر التاريخ", disabled }: {
  id: string; value: string; onChange: (v: string) => void; min?: string; placeholder?: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = value ? parse(value) : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button id={id} type="button" disabled={disabled} aria-haspopup="dialog"
          className={`${neutralFieldClassName} flex items-center justify-between gap-2 text-start`}>
          <span className={value ? "text-foreground" : "text-muted-foreground"}>{value ? <bdi dir="ltr" className="tabular-nums">{slashDate(value)}</bdi> : placeholder}</span>
          <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0">
        <Calendar mode="single" selected={selected} defaultMonth={selected ?? (min ? parse(min) : undefined)}
          disabled={min ? { before: parse(min) } : undefined} startMonth={min ? parse(min) : undefined}
          onSelect={(d) => { if (d) { onChange(iso(d)); setOpen(false); } }} />
      </PopoverContent>
    </Popover>
  );
}
