import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const badgeVariants = cva(
  "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "bg-secondary text-secondary-foreground",
        success: "bg-green-100 text-green-700",
        danger: "bg-red-100 text-red-700",
        paid: "bg-blue-100 text-blue-700",
        unpaid: "bg-yellow-100 text-yellow-700",
        // حالات البلاغ
        open: "bg-red-100 text-red-700",
        visited: "bg-blue-100 text-blue-700",
        processed: "bg-indigo-100 text-indigo-700",
        awaiting_quote: "bg-orange-100 text-orange-800",
        resolved: "bg-green-100 text-green-700",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant, className }))}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
