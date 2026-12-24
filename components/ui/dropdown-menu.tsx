"use client"

import * as React from "react"
import { cn } from "cn"
import { DropdownMenu as MenuPrimitive } from "radix-ui"
import { CheckIcon } from "lucide-react"

// قائمة إجراءات منسدلة بأسلوب Apple: سطح أبيض بزوايا ناعمة، وعناصر بارتفاع لمسة كاملة (44px).
function DropdownMenu(props: React.ComponentProps<typeof MenuPrimitive.Root>) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" dir="rtl" {...props} />
}

const DropdownMenuTrigger = MenuPrimitive.Trigger
const DropdownMenuGroup = MenuPrimitive.Group

function DropdownMenuContent({ className, sideOffset = 6, align = "end", ...props }: React.ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        data-slot="dropdown-menu-content"
        sideOffset={sideOffset}
        align={align}
        collisionPadding={12}
        className={cn(
          "z-50 min-w-56 overflow-hidden rounded-2xl bg-white p-1.5 text-foreground shadow-xl ring-1 ring-black/10 outline-none",
          "max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto",
          "data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 motion-reduce:animate-none",
          className
        )}
        {...props}
      />
    </MenuPrimitive.Portal>
  )
}

function DropdownMenuItem({ className, variant = "default", ...props }: React.ComponentProps<typeof MenuPrimitive.Item> & { variant?: "default" | "destructive" }) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      data-variant={variant}
      className={cn(
        "relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl px-3 text-[15px] outline-none select-none",
        "data-highlighted:bg-secondary data-disabled:pointer-events-none data-disabled:opacity-50",
        "[&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
        variant === "destructive" && "text-destructive data-highlighted:bg-red-50 [&_svg]:text-destructive",
        className
      )}
      {...props}
    />
  )
}

/** عنصر تبديل (مرشّح يُفعَّل ويُلغى): علامة صح في النهاية عند التفعيل، والقائمة تبقى مفتوحة إن مُنع onSelect */
function DropdownMenuCheckboxItem({ className, children, ...props }: React.ComponentProps<typeof MenuPrimitive.CheckboxItem>) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-checkbox-item"
      className={cn(
        "relative flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl ps-3 pe-9 text-[15px] outline-none select-none",
        "data-highlighted:bg-secondary data-disabled:pointer-events-none data-disabled:opacity-50",
        "[&_svg]:size-[18px] [&_svg]:shrink-0 [&_svg]:text-muted-foreground",
        className
      )}
      {...props}
    >
      {children}
      <MenuPrimitive.ItemIndicator className="absolute end-3 flex items-center text-primary">
        <CheckIcon className="size-[18px] text-primary!" />
      </MenuPrimitive.ItemIndicator>
    </MenuPrimitive.CheckboxItem>
  )
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof MenuPrimitive.Separator>) {
  return <MenuPrimitive.Separator data-slot="dropdown-menu-separator" className={cn("-mx-1.5 my-1.5 h-px bg-border/70", className)} {...props} />
}

function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof MenuPrimitive.Label>) {
  return <MenuPrimitive.Label data-slot="dropdown-menu-label" className={cn("px-3 pt-1.5 pb-1 text-xs font-medium text-muted-foreground", className)} {...props} />
}

export { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuCheckboxItem, DropdownMenuSeparator, DropdownMenuLabel }
