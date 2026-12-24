"use client"

import * as React from "react"
import { cn } from "cn"

/**
 * مفتاح مقسّم بأسلوب Apple: شريط رمادي والخيار المختار حبّة بيضاء بظل خفيف.
 * دلالياً مجموعة اختيار (radiogroup): Tab يدخل إلى الخيار المختار، والأسهم تتنقل بين الخيارات (معكوسة في RTL).
 * compact: تبويبات رأس الصفحة، شريط محدود العرض في الوسط وخياراته متساوية (لا يمتد على عرض الشاشة)
 */
export function SegmentedControl<T extends string>({ value, onChange, options, label, className, variant = "default" }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: React.ReactNode }[]
  label: string
  className?: string
  variant?: "default" | "compact"
}) {
  const compact = variant === "compact"
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])
  const move = (from: number, step: number) => {
    const i = (from + step + options.length) % options.length
    onChange(options[i].value)
    refs.current[i]?.focus()
  }
  return (
    <div role="radiogroup" aria-label={label} className={cn(compact
      ? "mx-auto flex w-full max-w-sm items-center rounded-xl bg-muted p-1"
      : "flex w-fit max-w-full items-center gap-0.5 overflow-x-auto rounded-xl bg-secondary/40 p-1", className)}>
      {options.map((o, i) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              const rtl = getComputedStyle(e.currentTarget).direction === "rtl"
              if (e.key === "ArrowLeft") { e.preventDefault(); move(i, rtl ? 1 : -1) }
              else if (e.key === "ArrowRight") { e.preventDefault(); move(i, rtl ? -1 : 1) }
            }}
            className={cn(compact
              ? "flex-1 cursor-pointer whitespace-nowrap rounded-lg py-2 text-center text-sm font-semibold transition-all outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              : "min-h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-lg px-3.5 text-sm font-medium transition-[color,background-color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
              compact
                ? on ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                : on ? "bg-white text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
