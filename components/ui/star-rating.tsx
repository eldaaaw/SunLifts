"use client"

import * as React from "react"
import { Star } from "lucide-react"
import { cn } from "cn"

/**
 * تقييم بالنجوم (1 إلى 5): المرور يعاين، والضغط يختار، و«مسح التقييم» يعيده بلا تقييم.
 * دلالياً مجموعة اختيار (radiogroup): Tab يدخل إلى النجمة المختارة، والأسهم تغيّر القيمة (معكوسة في RTL).
 * القيمة المحفوظة قد تكون نصفية (4.5 من القائمة القديمة): تُعرض كما هي، والاختيار بنجوم كاملة.
 */
export function StarRating({ value, onChange, label, id }: { value: number | null; onChange: (v: number | null) => void; label: string; id?: string }) {
  const [hover, setHover] = React.useState<number | null>(null)
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])
  const shown = hover ?? value ?? 0
  const current = value == null ? 0 : Math.round(value)

  const move = (e: React.KeyboardEvent<HTMLButtonElement>, n: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl"
    const step = e.key === "ArrowLeft" ? (rtl ? 1 : -1) : e.key === "ArrowRight" ? (rtl ? -1 : 1) : e.key === "ArrowUp" ? 1 : e.key === "ArrowDown" ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = Math.min(5, Math.max(1, n + step))
    onChange(next)
    refs.current[next - 1]?.focus()
  }

  return (
    <div className="flex items-center gap-3">
      <div id={id} role="radiogroup" aria-label={label} className="flex items-center gap-1" onMouseLeave={() => setHover(null)}>
        {[1, 2, 3, 4, 5].map((n) => {
          const on = n <= shown
          return (
            <button key={n} ref={(el) => { refs.current[n - 1] = el }} type="button" role="radio" aria-checked={current === n} aria-label={`${n} من 5`}
              tabIndex={current === n || (current === 0 && n === 1) ? 0 : -1}
              onClick={() => onChange(n)} onMouseEnter={() => setHover(n)} onKeyDown={(e) => move(e, current || n)}
              className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
              <Star aria-hidden="true" fill={on ? "currentColor" : "none"}
                className={cn("size-6 cursor-pointer transition-transform hover:scale-110 motion-reduce:hover:scale-100", on ? "text-yellow-400" : "text-muted-foreground/30")} />
            </button>
          )
        })}
      </div>
      <span className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
        {value == null ? "بلا تقييم" : <bdi dir="ltr">{Number.isInteger(value) ? value : value.toFixed(1)} / 5</bdi>}
      </span>
      {value != null && (
        <button type="button" onClick={() => onChange(null)} className="ms-auto rounded-full px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground">
          مسح التقييم
        </button>
      )}
    </div>
  )
}
