"use client"

import * as React from "react"
import { cn } from "cn"

/**
 * مفتاح مقسّم مضغوط بأسلوب Apple لصفوف القوائم (بند فحص: العنوان يميناً والمفتاح يساراً): ضغطة واحدة للاختيار.
 * شريط رمادي والخيار المختار حبّة بيضاء بظل خفيف ولون دلالي (tone). أزراره 40px داخل شريط 44px،
 * وعرض كل خيار بقدر نصه (لا أعمدة متساوية) ليبقى لنص البند متسع على جوال 375px.
 * دلالياً مجموعة اختيار (radiogroup): Tab يدخل إلى المختار (أو الأول إن لم يُختر شيء)، والأسهم تتنقل وتختار (معكوسة في RTL).
 * داخل fieldset معطّل تتعطل أزراره تلقائياً.
 */
export function CompactSegment<T extends string>({ options, value, onChange, labelledBy, className }: {
  options: { value: T; label: string; tone?: string }[]
  value?: T
  onChange: (v: T) => void
  labelledBy: string
  className?: string
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])
  const picked = options.findIndex((o) => o.value === value)
  const focusable = picked >= 0 ? picked : 0
  const move = (from: number, step: number) => {
    const i = (from + step + options.length) % options.length
    onChange(options[i].value)
    refs.current[i]?.focus()
  }
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className={cn("grid shrink-0 grid-flow-col gap-0.5 rounded-[10px] bg-[#767680]/12 p-0.5", className)}>
      {options.map((o, i) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === focusable ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              const rtl = getComputedStyle(e.currentTarget).direction === "rtl"
              if (e.key === "ArrowLeft") { e.preventDefault(); move(i, rtl ? 1 : -1) }
              else if (e.key === "ArrowRight") { e.preventDefault(); move(i, rtl ? -1 : 1) }
            }}
            className={cn(
              "press-feedback h-10 min-w-11 whitespace-nowrap rounded-lg px-2 text-[13px] font-semibold transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-default",
              on ? cn("bg-white shadow-sm ring-1 ring-black/5", o.tone ?? "text-foreground") : "text-foreground/60 hover:text-foreground disabled:hover:text-foreground/60",
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
