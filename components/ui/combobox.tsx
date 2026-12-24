"use client"

import * as React from "react"
import { cn } from "cn"
import { Check, Search, X } from "lucide-react"
import { searchItems } from "@/lib/arabic-search"
import { fieldClassName } from "./field"

type ComboboxProps<T> = {
  id: string
  items: T[]
  value: T | null
  onChange: (item: T | null) => void
  /** عند كل كتابة في الحقل (لمسح رسالة الخطأ مثلاً) */
  onQueryChange?: (query: string) => void
  getKey: (item: T) => string
  getLabel: (item: T) => string
  /** نصوص البحث (الأول هو الأهم في الترتيب)؛ الافتراضي هو العنوان */
  getSearchText?: (item: T) => string[]
  renderItem?: (item: T) => React.ReactNode
  placeholder?: string
  emptyText?: string
  limit?: number
  /**
   * القائمة داخل تدفق الصفحة (تدفع ما تحتها) بدل طافية: داخل نافذة حوار جسمها قابل للتمرير
   * تُقصّ القائمة الطافية فلا تظهر، فتُستخدم هذه.
   */
  inline?: boolean
} & Pick<React.ComponentProps<"input">, "aria-invalid" | "aria-describedby" | "required">

/**
 * حقل بحث مع قائمة اختيار (ARIA combobox). الكتابة تُلغي الاختيار السابق،
 * والبحث متسامح مع الهمزات والتشكيل. الأسهم للتنقل، Enter للاختيار، Esc للإغلاق.
 * داخل نافذة حوار: امنع إغلاقها بـ Esc حين تكون القائمة مفتوحة (aria-expanded على الحقل).
 */
function Combobox<T>({ id, items, value, onChange, onQueryChange, getKey, getLabel, getSearchText, renderItem, placeholder, emptyText = "لا توجد نتائج", limit = 50, inline = false, ...aria }: ComboboxProps<T>) {
  const listId = `${id}-list`
  const [query, setQuery] = React.useState(value ? getLabel(value) : "")
  const [open, setOpen] = React.useState(false)
  const [active, setActive] = React.useState(0)
  const listRef = React.useRef<HTMLUListElement>(null)

  const typed = value && query === getLabel(value) ? "" : query
  const results = typed.trim() ? searchItems(items, typed, getSearchText ?? ((t) => [getLabel(t)]), limit) : items.slice(0, limit)
  const expanded = open && (results.length > 0 || typed.trim() !== "")

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active])

  function pick(item: T) {
    onChange(item)
    setQuery(getLabel(item))
    setOpen(false)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      if (!open) { setOpen(true); setActive(0); return }
      if (!results.length) return
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length)
    } else if (e.key === "Enter" && expanded && results[active]) {
      e.preventDefault()
      pick(results[active])
    } else if (e.key === "Escape" && open) {
      setOpen(false)
    }
  }

  return (
    <div data-slot="combobox" className="relative">
      <div className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        id={id}
        role="combobox"
        type="text"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && results[active] ? `${listId}-${active}` : undefined}
        className={cn(fieldClassName, "ps-10", value && "pe-11")}
        placeholder={placeholder}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          onQueryChange?.(e.target.value)
          setOpen(true)
          setActive(0)
          if (value) onChange(null)
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        {...aria}
      />
      {value && (
        <button
          type="button"
          aria-label="مسح الاختيار"
          className="press-feedback absolute end-1 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-black/5"
          onClick={() => { onChange(null); setQuery(""); document.getElementById(id)?.focus() }}
        >
          <X className="size-4" />
        </button>
      )}
      </div>
      <ul
        ref={listRef}
        id={listId}
        role="listbox"
        hidden={!expanded}
        className={inline
          ? "mt-1.5 max-h-56 overflow-y-auto overscroll-contain rounded-xl bg-white p-1 ring-1 ring-black/10"
          : "absolute inset-x-0 top-full z-20 mt-1.5 max-h-60 overflow-y-auto overscroll-contain rounded-xl bg-white p-1 shadow-lg ring-1 ring-black/10"}
      >
        {results.length === 0 ? (
          <li className="px-3 py-2.5 text-sm text-muted-foreground">{emptyText}</li>
        ) : results.map((item, i) => {
          const selected = value !== null && getKey(value) === getKey(item)
          return (
            <li
              key={getKey(item)}
              id={`${listId}-${i}`}
              data-index={i}
              role="option"
              aria-selected={selected}
              // يمنع فقدان التركيز قبل تسجيل النقرة
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(item)}
              onMouseMove={() => setActive(i)}
              className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-2", i === active && "bg-primary/8")}
            >
              <span className="min-w-0 flex-1">{renderItem ? renderItem(item) : getLabel(item)}</span>
              {selected && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * اختيار متعدد بالبحث (ARIA combobox): الاختيار يضيف العنصر أو يزيله ويُفرغ البحث فتتابع الاختيار،
 * والمختار حبّات تحت الحقل بزر إزالة. Backspace في حقل فارغ يزيل آخر حبّة.
 */
function MultiCombobox<T>({ id, items, selected, onChange, getKey, getLabel, getSearchText, renderItem, placeholder, emptyText = "لا توجد نتائج", limit = 50, ...aria }: {
  id: string
  items: T[]
  selected: T[]
  onChange: (items: T[]) => void
  getKey: (item: T) => string
  getLabel: (item: T) => string
  getSearchText?: (item: T) => string[]
  renderItem?: (item: T) => React.ReactNode
  placeholder?: string
  emptyText?: string
  limit?: number
} & Pick<React.ComponentProps<"input">, "aria-describedby">) {
  const listId = `${id}-list`
  const [query, setQuery] = React.useState("")
  const [open, setOpen] = React.useState(false)
  const [active, setActive] = React.useState(0)
  const listRef = React.useRef<HTMLUListElement>(null)
  const keys = new Set(selected.map(getKey))

  const results = query.trim() ? searchItems(items, query, getSearchText ?? ((t) => [getLabel(t)]), limit) : items.slice(0, limit)
  const expanded = open && (results.length > 0 || query.trim() !== "")

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active])

  function toggle(item: T) {
    onChange(keys.has(getKey(item)) ? selected.filter((x) => getKey(x) !== getKey(item)) : [...selected, item])
    setQuery("")
    setActive(0)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      if (!open) { setOpen(true); setActive(0); return }
      if (!results.length) return
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length)
    } else if (e.key === "Enter" && expanded && results[active]) {
      e.preventDefault()
      toggle(results[active])
    } else if (e.key === "Escape" && open) {
      setOpen(false)
    } else if (e.key === "Backspace" && query === "" && selected.length) {
      onChange(selected.slice(0, -1))
    }
  }

  return (
    <div data-slot="multi-combobox">
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          id={id}
          role="combobox"
          type="text"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listId}
          aria-activedescendant={expanded && results[active] ? `${listId}-${active}` : undefined}
          className={cn(fieldClassName, "ps-10")}
          placeholder={placeholder}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0) }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          {...aria}
        />
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          hidden={!expanded}
          className="absolute inset-x-0 top-full z-20 mt-1.5 max-h-60 overflow-y-auto overscroll-contain rounded-xl bg-white p-1 shadow-lg ring-1 ring-black/10"
        >
          {results.length === 0 ? (
            <li className="px-3 py-2.5 text-sm text-muted-foreground">{emptyText}</li>
          ) : results.map((item, i) => {
            const on = keys.has(getKey(item))
            return (
              <li
                key={getKey(item)}
                id={`${listId}-${i}`}
                data-index={i}
                role="option"
                aria-selected={on}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => toggle(item)}
                onMouseMove={() => setActive(i)}
                className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-3 py-2", i === active && "bg-primary/8")}
              >
                <span className="min-w-0 flex-1">{renderItem ? renderItem(item) : getLabel(item)}</span>
                {on && <Check aria-hidden="true" className="size-4 shrink-0 text-primary" />}
              </li>
            )
          })}
        </ul>
      </div>
      {selected.length > 0 && (
        <ul aria-label="المختارة" className="mt-2 flex flex-wrap gap-1.5">
          {selected.map((item) => (
            <li key={getKey(item)} className="flex max-w-full items-center gap-1 rounded-full bg-primary/10 py-1 ps-3 pe-1 text-sm font-medium text-primary">
              <span className="truncate">{getLabel(item)}</span>
              <button type="button" aria-label={`إزالة ${getLabel(item)}`} onClick={() => onChange(selected.filter((x) => getKey(x) !== getKey(item)))}
                className="press-feedback relative flex size-6 shrink-0 items-center justify-center rounded-full hover:bg-primary/15 after:absolute after:-inset-2.5 after:content-['']">
                <X aria-hidden="true" className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export { Combobox, MultiCombobox }
