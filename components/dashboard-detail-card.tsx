"use client";

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronLeft, Inbox } from "lucide-react";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { money } from "@/lib/totals";
import type { DetailGroup, DetailKind, DetailRow } from "@/lib/dashboard-details";

/** تفاعل موحّد لبطاقات ملخص الأعمال: تكبير خفيف عند المرور، وانضغاط عند الضغط */
export const CARD_HOVER = "cursor-pointer transition-[scale,box-shadow,background-color] duration-200 ease-out hover:scale-[1.01] hover:shadow-[0_8px_24px_rgba(0,0,0,0.07)] active:scale-[0.99] motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100";

// ما زاد في المجموعة يُفتح في صفحة القائمة نفسها بمرشحها
const LIMIT = 50;

/**
 * يجعل البطاقة كلها زراً يفتح تفاصيلها في نافذة دون مغادرة الصفحة. الزر طبقة شفافة فوق المحتوى
 * (لا غلافاً حوله) فتبقى العناوين عناوين لقارئات الشاشة. بلا kind (لا صلاحية للقائمة) تبقى البطاقة ثابتة.
 */
export function DetailCard({ kind, year, title, description, label, className, children }: {
  kind?: DetailKind; year: number; title: string; description: string; label: string; className: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<DetailGroup[] | null>(null);
  const [error, setError] = useState("");
  // رقم آخر طلب: ردّ طلبٍ أقدم (فتح وإغلاق سريع) لا يكتب فوق الأحدث
  const req = useRef(0);

  const load = () => {
    const id = ++req.current;
    setGroups(null);
    setError("");
    fetch(`/api/dashboard?kind=${kind}&year=${year}`, { cache: "no-store" })
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "تعذّر تحميل التفاصيل");
        return body.groups as DetailGroup[];
      })
      .then((list) => { if (id === req.current) setGroups(list); })
      .catch((e: Error) => { if (id === req.current) setError(e.message); });
  };

  if (!kind) return <div className={className}>{children}</div>;
  const shown = groups?.filter((g) => g.rows.length > 0) ?? [];

  return (
    <Dialog open={open} onOpenChange={(next) => { setOpen(next); if (next) load(); }}>
      <div className={`relative ${className} ${CARD_HOVER}`}>
        {children}
        <DialogTrigger asChild>
          <button type="button" aria-label={label} className="absolute inset-0 cursor-pointer rounded-[inherit] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary" />
        </DialogTrigger>
      </div>

      <DialogContent dir="rtl" className="max-h-[85dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-lg">
        <DialogHeader className="px-5 pt-5 pb-4">
          <DialogTitle className="text-xl font-bold">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
          {shown.length > 1 && (
            <ul aria-label="ملخص المجموعات" className="mt-1 flex flex-wrap gap-1.5 text-xs font-semibold">
              {shown.map((g) => (
                <li key={g.key} className="flex items-center gap-1.5 rounded-full bg-secondary/70 px-2.5 py-1 tabular-nums">
                  {g.color && <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: g.color }} />}
                  {g.label} {g.rows.length}
                </li>
              ))}
            </ul>
          )}
        </DialogHeader>
        <DialogBody className="space-y-5 px-3 pb-4">
          {error ? (
            <p role="alert" className="px-2 py-6 text-center text-sm text-[#B91C1C]">{error}</p>
          ) : groups === null ? (
            <div role="status" className="space-y-2">
              <span className="sr-only">جارٍ التحميل…</span>
              {[0, 1, 2].map((i) => <div key={i} aria-hidden="true" className="h-16 animate-pulse rounded-2xl bg-secondary/60 motion-reduce:animate-none" />)}
            </div>
          ) : shown.length === 0 ? (
            <div className="flex flex-col items-center px-4 py-10 text-center">
              <Inbox aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
              <p className="mt-3 font-semibold">لا توجد سجلات</p>
            </div>
          ) : shown.map((g) => <Group key={g.key} group={g} />)}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function Group({ group: g }: { group: DetailGroup }) {
  const more = g.rows.length - LIMIT;
  return (
    <section aria-label={g.label}>
      <div className="flex items-center justify-between gap-3 px-2 pb-2">
        <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          {g.color && <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: g.color }} />}
          <span className="truncate">{g.label}</span>
          <span className="font-medium tabular-nums text-muted-foreground">{g.rows.length}</span>
        </h3>
        {!!g.total && <Amount value={g.total} />}
      </div>
      <ul className="divide-y divide-black/5 rounded-2xl bg-secondary/60 px-1">
        {g.rows.slice(0, LIMIT).map((r) => <li key={r.id}><Row row={r} /></li>)}
      </ul>
      {g.href && (
        <Link href={g.href} className="press-feedback mt-1.5 inline-flex min-h-9 cursor-pointer items-center gap-0.5 rounded-full px-3 text-sm font-medium text-primary hover:bg-primary/5">
          {more > 0 ? `عرض ${more} أخرى في القائمة` : "فتح في القائمة"}<ChevronLeft aria-hidden="true" className="size-4" />
        </Link>
      )}
    </section>
  );
}

function Row({ row }: { row: DetailRow }) {
  const body = (
    <>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{row.title}</span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{row.subtitle}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        {row.value !== undefined && <Amount value={row.value} />}
        {row.badge && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden="true" className="size-2 rounded-full" style={{ backgroundColor: row.badge.color }} />{row.badge.label}
          </span>
        )}
      </span>
    </>
  );
  const cls = "flex items-center justify-between gap-3 rounded-xl px-3 py-3";
  return row.href
    ? <Link href={row.href} className={`${cls} cursor-pointer transition-colors hover:bg-black/[0.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary`}>{body}</Link>
    : <div className={cls}>{body}</div>;
}

function Amount({ value }: { value: number }) {
  return (
    <span className="text-sm font-semibold tabular-nums">
      <bdi dir="ltr">{money(value)}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span>
    </span>
  );
}
