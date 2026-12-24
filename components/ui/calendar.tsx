"use client"

import * as React from "react"
import { DayPicker, type DayPickerProps } from "react-day-picker"
import { arSA } from "react-day-picker/locale"
import { ChevronLeft, ChevronRight } from "lucide-react"

/**
 * تقويم Shadcn (react-day-picker v9) بالعربية من اليمين لليسار، والأرقام لاتينية كبقية الواجهة.
 * الألوان محايدة: اليوم المختار بلون النص الداكن، واليوم الحالي بخط عريض.
 */
function Calendar({ classNames, ...props }: DayPickerProps) {
  return (
    <DayPicker
      locale={arSA}
      dir="rtl"
      numerals="latn"
      showOutsideDays
      classNames={{
        root: "p-3",
        months: "relative",
        month: "space-y-3",
        month_caption: "flex h-9 items-center justify-center text-sm font-semibold",
        nav: "absolute inset-x-0 top-0 z-10 flex h-9 items-center justify-between",
        button_previous: "flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-slate-900",
        button_next: "flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30 focus-visible:outline-2 focus-visible:outline-slate-900",
        month_grid: "border-collapse",
        weekdays: "flex",
        weekday: "w-9 text-center text-xs font-normal text-muted-foreground",
        week: "mt-1 flex",
        day: "size-9 p-0 text-center text-sm",
        day_button: "size-9 rounded-full tabular-nums transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900",
        selected: "[&>button]:bg-slate-900 [&>button]:text-white [&>button]:hover:bg-slate-900",
        today: "[&>button]:font-bold",
        outside: "text-muted-foreground/40",
        disabled: "text-muted-foreground/30 [&>button]:cursor-not-allowed [&>button]:hover:bg-transparent",
        hidden: "invisible",
        ...classNames,
      }}
      components={{
        // التقويم من اليمين لليسار دائماً: «السابق» في اليمين يشير يميناً، و«التالي» في اليسار يشير يساراً
        Chevron: ({ orientation }) => (orientation === "left" ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />),
      }}
      {...props}
    />
  )
}

export { Calendar }
