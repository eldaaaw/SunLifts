import * as React from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react"
import { cn } from "cn"

/*
 * ترقيم الصفحات (بنية Shadcn) للواجهة العربية: السابق في البداية (يمين) وسهمه يشير يميناً، والأرقام تتصاعد نحو اليسار.
 * الروابط عادية (href) فيبقى رقم الصفحة في الرابط، وتعمل في مكوّنات الخادم. مساحة اللمس 44 نقطة.
 */
function Pagination({ className, ...props }: React.ComponentProps<"nav">) {
  return <nav aria-label="التنقل بين الصفحات" data-slot="pagination" className={cn("mx-auto flex w-full items-center justify-between gap-2", className)} {...props} />
}

function PaginationContent({ className, ...props }: React.ComponentProps<"ul">) {
  return <ul data-slot="pagination-content" className={cn("flex items-center gap-1", className)} {...props} />
}

function PaginationItem(props: React.ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />
}

const base = "press-feedback inline-flex min-h-11 items-center justify-center rounded-xl border text-sm tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-slate-900/20"

type LinkProps = { isActive?: boolean } & Omit<React.ComponentProps<typeof Link>, "href"> & { href: string }

function PaginationLink({ className, isActive, ...props }: LinkProps) {
  return (
    <Link aria-current={isActive ? "page" : undefined} data-slot="pagination-link" data-active={isActive}
      className={cn(base, "min-w-11 px-2",
        isActive ? "border-slate-200 bg-slate-100 font-medium text-slate-900" : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900",
        className)}
      {...props} />
  )
}

/** السابق/التالي: النص يظهر من عرض sm، وعلى الجوال سهم وحده (باسمه لقارئ الشاشة). بلا href = معطّل في مكانه فلا تتحرك الأرقام */
function Edge({ href, label, rel, icon, className }: { href?: string; label: string; rel: "prev" | "next"; icon: React.ReactNode; className?: string }) {
  const cls = cn(base, "gap-1 border-border/60 bg-white px-3 font-semibold text-slate-900 shadow-sm sm:px-4", className)
  const body = <>{rel === "prev" && icon}<span className="hidden sm:inline">{label}</span>{rel === "next" && icon}</>
  if (!href) return <span aria-disabled="true" aria-label={label} className={cn(cls, "pointer-events-none opacity-40 shadow-none")}>{body}</span>
  return <Link href={href} rel={rel} aria-label={label} data-slot="pagination-link" className={cn(cls, "hover:bg-slate-50")}>{body}</Link>
}

function PaginationPrevious({ href, className }: { href?: string; className?: string }) {
  return <Edge href={href} rel="prev" label="الصفحة السابقة" className={className} icon={<ChevronRight aria-hidden="true" className="size-4" />} />
}

function PaginationNext({ href, className }: { href?: string; className?: string }) {
  return <Edge href={href} rel="next" label="الصفحة التالية" className={className} icon={<ChevronLeft aria-hidden="true" className="size-4" />} />
}

function PaginationEllipsis({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span aria-hidden="true" data-slot="pagination-ellipsis" className={cn("flex size-11 items-center justify-center text-slate-400", className)} {...props}>
      <MoreHorizontal className="size-4" />
    </span>
  )
}

export { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationPrevious, PaginationNext, PaginationEllipsis }
