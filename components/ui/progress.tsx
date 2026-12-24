"use client"

import * as React from "react"
import { Progress as ProgressPrimitive } from "radix-ui"
import { cn } from "cn"

/** شريط تقدّم (Shadcn): مسار رملي هادئ وتعبئة خضراء داكنة تبدأ من بداية السطر (اليمين في RTL) */
function Progress({ className, value, indicatorClassName, ...props }: React.ComponentProps<typeof ProgressPrimitive.Root> & { indicatorClassName?: string }) {
  const v = Math.min(100, Math.max(0, value ?? 0))
  return (
    <ProgressPrimitive.Root data-slot="progress" value={v} className={cn("relative flex h-1.5 w-full overflow-hidden rounded-full bg-[#dad7cd]", className)} {...props}>
      <ProgressPrimitive.Indicator data-slot="progress-indicator" className={cn("h-full rounded-full bg-[#344e41] transition-[width] duration-300 motion-reduce:transition-none", indicatorClassName)} style={{ width: `${v}%` }} />
    </ProgressPrimitive.Root>
  )
}

export { Progress }
