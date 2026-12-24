"use client"

import * as React from "react"
import { cn } from "cn"
import { LoaderCircle, Search, X } from "lucide-react"

/**
 * شريط البحث الموحّد في كل التطبيق: حبّة كاملة الاستدارة بخلفية هادئة بلا حدود صلبة،
 * أيقونة العدسة في بداية السطر (اليمين)، زر مسح عند وجود نص، وحلقة تركيز ناعمة.
 * pending: يستبدل العدسة بمؤشر تحميل أثناء جلب النتائج.
 */
function SearchBar({ value, onChange, label, placeholder, pending = false, onSubmit, autoFocus, className }: {
  value: string
  onChange: (value: string) => void
  /** اسم الحقل لقارئات الشاشة (مثل «بحث في العملاء») */
  label: string
  placeholder?: string
  pending?: boolean
  /** Enter: تطبيق فوري دون انتظار التأخير */
  onSubmit?: () => void
  autoFocus?: boolean
  className?: string
}) {
  const input = React.useRef<HTMLInputElement>(null)
  return (
    <form
      role="search"
      onSubmit={(e) => { e.preventDefault(); onSubmit?.() }}
      className={cn(
        "relative flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border-0 bg-secondary/50 px-4 ring-1 ring-inset ring-black/[0.04] transition-colors",
        "hover:bg-secondary/70 focus-within:ring-2 focus-within:ring-primary/30",
        className
      )}
    >
      {pending
        ? <LoaderCircle aria-hidden="true" className="size-5 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none" />
        : <Search aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />}
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground/80 [&::-webkit-search-cancel-button]:appearance-none"
      />
      {value && (
        <button
          type="button"
          aria-label="مسح البحث"
          onClick={() => { onChange(""); input.current?.focus() }}
          className="press-feedback -me-2 flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-black/5"
        >
          <X className="size-4" />
        </button>
      )}
    </form>
  )
}

/** زر أيقونة بجانب البحث (مثل التصفية) بالشكل نفسه */
const searchSideButtonClass = "press-feedback relative flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary/50 text-foreground ring-1 ring-inset ring-black/[0.04] transition-colors hover:bg-secondary/70 data-[state=open]:bg-secondary"

export { SearchBar, searchSideButtonClass }
