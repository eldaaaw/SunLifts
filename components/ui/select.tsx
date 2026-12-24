import * as React from "react"
import { cn } from "cn"
import { ChevronDown } from "lucide-react"
import { fieldClassName } from "./field"

// قائمة اختيار أصلية: تفتح منتقي النظام على الجوال (الأنسب لقائمة قصيرة ثابتة).
function Select({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div data-slot="select" className="relative">
      <select className={cn(fieldClassName, "appearance-none pe-10", className)} {...props}>
        {children}
      </select>
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </div>
  )
}

export { Select }
