"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, Inbox, Wrench } from "lucide-react";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { fmtDateTime } from "@/components/archive-ui";
import { STAT_CARD } from "@/components/dashboard-stat-cards";
import { PRIORITY_LABEL, TICKET_LABEL, TICKET_PRIORITIES, type Ticket, type TicketPriority } from "@/lib/tickets";

const PRIORITY_BADGE: Record<TicketPriority, string> = {
  critical: "bg-red-50 text-red-700",
  high: "bg-orange-50 text-orange-700",
  normal: "bg-blue-50 text-blue-700",
};
const RANK: Record<TicketPriority, number> = { critical: 0, high: 1, normal: 2 };

const ticketCount = (n: number) =>
  n === 0 ? "لا توجد بلاغات" : n === 1 ? "بلاغ واحد" : n === 2 ? "بلاغان" : n <= 10 ? `${n} بلاغات` : `${n} بلاغاً`;

/** بطاقة لوحة المعلومات: عدد البلاغات التي لم تُغلق، وتفتح ملخصها في نافذة دون مغادرة الصفحة */
export function TicketSummaryCard({ tickets, className = "" }: { tickets: Ticket[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const counts = Object.fromEntries(TICKET_PRIORITIES.map((p) => [p, tickets.filter((t) => t.priority === p).length])) as Record<TicketPriority, number>;
  const urgent = (["critical", "high"] as const).filter((p) => counts[p] > 0);
  // الأخطر أولاً، ثم الأحدث
  const sorted = [...tickets].sort((a, b) => RANK[a.priority] - RANK[b.priority] || b.createdAt.localeCompare(a.createdAt));
  const well = counts.critical > 0 ? "bg-[#FEE2E2] text-[#B91C1C]" : counts.high > 0 ? "bg-[#FFEDD5] text-[#C2410C]" : "bg-[#F0F9FF] text-[#0284C7]";

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={`بلاغات لم تُغلق: ${ticketCount(tickets.length)}${urgent.length ? `، منها ${urgent.map((p) => `${counts[p]} ${PRIORITY_LABEL[p]}`).join(" و")}` : ""}. اعرض الملخص`}
          className={`${STAT_CARD} hover:bg-sky-50 ${className}`}
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className={`flex size-7 shrink-0 items-center justify-center rounded-full ${well}`}><Wrench aria-hidden="true" className="size-4" strokeWidth={1.75} /></span>
            <span className="truncate text-sm font-medium text-muted-foreground">بلاغات لم تُغلق</span>
          </span>
          {/* الرقم ثم أهم الأولويات بجانبه في السطر نفسه (لا سطر ثالث في البطاقة المدمجة) */}
          <span className="flex min-w-0 items-end gap-2">
            <span className="text-3xl leading-none font-bold tracking-tight tabular-nums">{tickets.length}</span>
            {urgent.length > 0 && (
              <span className="flex min-w-0 flex-wrap gap-1 overflow-hidden text-xs font-semibold">
                {urgent.slice(0, 1).map((p) => <span key={p} className={`truncate rounded-full px-2 py-0.5 tabular-nums ${PRIORITY_BADGE[p]}`}>{counts[p]} {PRIORITY_LABEL[p]}</span>)}
              </span>
            )}
          </span>
        </button>
      </DialogTrigger>

      <DialogContent dir="rtl" className="max-h-[85dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-lg">
        <DialogHeader className="px-5 pt-5 pb-4">
          <DialogTitle className="text-xl font-bold">ملخص البلاغات</DialogTitle>
          <DialogDescription>{ticketCount(tickets.length)} لم {tickets.length === 1 ? "يُغلق" : "تُغلق"} بعد، الأهم أولاً.</DialogDescription>
          {tickets.length > 0 && (
            <ul aria-label="حسب درجة الأهمية" className="mt-1 flex flex-wrap gap-1.5 text-xs font-semibold">
              {TICKET_PRIORITIES.filter((p) => counts[p] > 0).map((p) => (
                <li key={p} className={`rounded-full px-2.5 py-1 tabular-nums ${PRIORITY_BADGE[p]}`}>{counts[p]} {PRIORITY_LABEL[p]}</li>
              ))}
            </ul>
          )}
        </DialogHeader>
        <DialogBody className="px-3 pb-3">
          {sorted.length === 0 ? (
            <div className="flex flex-col items-center px-4 py-10 text-center">
              <Inbox aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
              <p className="mt-3 font-semibold">لا توجد بلاغات مفتوحة</p>
            </div>
          ) : (
            <ul className="divide-y divide-black/5 rounded-2xl bg-secondary/60 px-1">
              {sorted.map((t) => (
                <li key={t.id}>
                  <Link href={`/tickets?ticket=${t.id}`} className="group flex cursor-pointer items-center justify-between gap-3 rounded-md p-2 transition-colors hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary dark:hover:bg-slate-800">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold">{t.client}</span>
                      <span className="block truncate text-sm font-semibold text-foreground/70">{t.location}</span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        <time dateTime={t.createdAt}>{fmtDateTime(t.createdAt)}</time>
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        {TICKET_LABEL[t.status]}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${PRIORITY_BADGE[t.priority]}`}>{PRIORITY_LABEL[t.priority]}</span>
                      <ChevronLeft aria-hidden="true" className="h-4 w-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
