"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "radix-ui"
import { Check, ChevronDown } from "lucide-react"
import { cn } from "cn"
import { fieldClassName } from "./field"

/**
 * قائمة اختيار مخصّصة (Radix Select): تُفتح في طبقة فوق الصفحة (portal) بمحاذاة الحقل، فلا تتجاوز حدود النوافذ
 * ولا تظهر قائمة النظام الأصلية. لوحة المفاتيح والقارئ الشاشي كالقائمة الأصلية. القيمة الفارغة غير مسموحة في Radix،
 * فاستخدم قيمة صريحة (مثل "none") لخيار «بلا».
 */
export function ChoiceSelect<T extends string>({ id, value, onValueChange, options, placeholder, className, disabled, "aria-describedby": describedBy }: {
  id?: string
  value: T
  onValueChange: (v: T) => void
  options: { value: T; label: React.ReactNode }[]
  placeholder?: string
  className?: string
  disabled?: boolean
  "aria-describedby"?: string
}) {
  return (
    <SelectPrimitive.Root dir="rtl" value={value} onValueChange={(v) => onValueChange(v as T)} disabled={disabled}>
      <SelectPrimitive.Trigger id={id} aria-describedby={describedBy}
        className={cn(fieldClassName, "flex items-center justify-between gap-2 text-start data-[placeholder]:text-muted-foreground/70", className)}>
        <SelectPrimitive.Value placeholder={placeholder} />
        <SelectPrimitive.Icon asChild><ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /></SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={6}
          className="z-[60] max-h-[min(var(--radix-select-content-available-height),18rem)] min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl bg-white p-1 shadow-xl ring-1 ring-black/10 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95">
          <SelectPrimitive.Viewport>
            {options.map((o) => (
              <SelectPrimitive.Item key={o.value} value={o.value}
                className="relative flex min-h-11 cursor-pointer select-none items-center rounded-lg ps-9 pe-3 text-base outline-none data-[highlighted]:bg-secondary data-[state=checked]:font-semibold">
                <SelectPrimitive.ItemIndicator className="absolute start-3 flex items-center text-primary"><Check aria-hidden="true" className="size-4" /></SelectPrimitive.ItemIndicator>
                <SelectPrimitive.ItemText>{o.label}</SelectPrimitive.ItemText>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  )
}
