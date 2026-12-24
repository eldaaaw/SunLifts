"use client"

import * as React from "react"
import { cn } from "cn"
import { Dialog as SheetPrimitive } from "radix-ui"
import { XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"

const Sheet = SheetPrimitive.Root
const SheetTrigger = SheetPrimitive.Trigger
const SheetClose = SheetPrimitive.Close

// ورقة سفلية على الهاتف، ولوحة جانبية على الشاشات الأوسع: عند حافة النهاية (اليسار في RTL) افتراضياً،
// أو البداية (اليمين) بـ side="start".
const SIDE = {
  end: "md:end-0 md:rounded-s-3xl md:pe-[env(safe-area-inset-left)] md:data-open:slide-in-from-end md:data-closed:slide-out-to-end",
  start: "md:start-0 md:rounded-e-3xl md:ps-[env(safe-area-inset-right)] md:data-open:slide-in-from-start md:data-closed:slide-out-to-start",
}

function SheetContent({ className, children, side = "end", overlayClassName, showCloseButton = true, ...props }: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: keyof typeof SIDE
  /** خلفية أقوى عند الحاجة (مثل نموذج إدخال طويل) */
  overlayClassName?: string
  /** false: زر إغلاق خاص داخل رأس الورقة بدل الزر العائم */
  showCloseButton?: boolean
}) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay
        data-slot="sheet-overlay"
        className={cn("fixed inset-0 z-50 bg-black/25 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 motion-reduce:animate-none", overlayClassName)}
      />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        dir="rtl"
        className={cn(
          "fixed z-50 flex flex-col bg-background text-foreground shadow-2xl outline-none duration-300 ease-out data-open:animate-in data-closed:animate-out motion-reduce:animate-none",
          "inset-x-0 bottom-0 max-h-[92dvh] rounded-t-3xl pb-[env(safe-area-inset-bottom)] data-open:slide-in-from-bottom data-closed:slide-out-to-bottom",
          "md:inset-x-auto md:inset-y-0 md:max-h-none md:w-[28rem] md:rounded-none md:pt-[env(safe-area-inset-top)] md:data-open:slide-in-from-bottom-0 md:data-closed:slide-out-to-bottom-0",
          SIDE[side],
          className
        )}
        {...props}
      >
        <span aria-hidden="true" className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-black/15 md:hidden" />
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close asChild>
            <Button variant="ghost" size="icon" type="button" className="absolute top-3 end-3 size-11 rounded-full text-muted-foreground md:top-[calc(0.75rem+env(safe-area-inset-top))]">
              <XIcon />
              <span className="sr-only">إغلاق</span>
            </Button>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Content>
    </SheetPrimitive.Portal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sheet-header" className={cn("shrink-0 px-5 pt-4 pe-16 md:pt-6", className)} {...props} />
}

// يتمرر المحتوى وحده؛ الرأس والإجراءات ثابتة.
function SheetBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sheet-body" className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4", className)} {...props} />
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="sheet-footer" className={cn("shrink-0 border-t border-black/5 bg-white/80 px-5 py-4 backdrop-blur", className)} {...props} />
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn("text-xl leading-relaxed font-bold", className)} {...props} />
}

function SheetDescription({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return <SheetPrimitive.Description data-slot="sheet-description" className={cn("text-sm text-muted-foreground", className)} {...props} />
}

export { Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetBody, SheetFooter, SheetTitle, SheetDescription }
