"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CalendarClock, ChevronLeft, CircleCheck, ListTodo } from "lucide-react";
import { cn } from "cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { pendingTasksPhrase } from "@/lib/task-labels";
import type { NoticeSummary } from "@/lib/notifications";

/**
 * جرس الإشعارات: شارة حمراء بعدد كل ما يحتاج انتباهك، ومنبثقة مختصرة —
 * المهام المعلقة مثبتة أولاً، ثم إشعاراتك غير المقروءة، ثم مجموعات التنبيهات — ورابط لصفحة الإشعارات كاملة.
 */
/** كل دقيقة (والصفحة ظاهرة)، وعند العودة إليها: يُجلب الملخص فيظهر الإسناد الجديد بلا إعادة تحميل */
const POLL_MS = 60_000;

export function NotificationsPopover({ summary: initial, active, focusClass }: { summary: NoticeSummary; active: boolean; focusClass: string }) {
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState<{ base: NoticeSummary; value: NoticeSummary } | null>(null);
  // ملخص الخادم الأحدث (تنقّل الصفحات) يتقدّم على ما جُلب قبله
  const summary = live && live.base === initial ? live.value : initial;
  useEffect(() => {
    let stop = false;
    const pull = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/notifications/summary", { cache: "no-store" });
        if (r.ok && !stop) { const value = (await r.json()) as NoticeSummary; setLive({ base: initial, value }); }
      } catch { /* الشبكة: نبقي آخر ملخص */ }
    };
    const id = setInterval(pull, POLL_MS);
    const onShow = () => { void pull(); };
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("focus", onShow);
    return () => { stop = true; clearInterval(id); document.removeEventListener("visibilitychange", onShow); window.removeEventListener("focus", onShow); };
  }, [initial]);
  const { total, pendingTasks, unread, groups } = summary;
  const close = () => setOpen(false);
  // فتح إشعار شخصي من هنا يعلّمه مقروءاً (keepalive: يكتمل الطلب ولو انتقلت الصفحة)
  const read = (id: string) => { void fetch("/api/notifications/read", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [id] }) }); close(); };
  const row = "flex items-center gap-3 rounded-2xl px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:outline-none";
  const empty = total === 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={total > 0 ? `الإشعارات، ${total} تنبيه` : "الإشعارات"} aria-current={active ? "page" : undefined}
          className={cn(focusClass, "inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md transition-colors duration-300 ease-in-out",
            active || open ? "text-foreground" : "text-foreground/70 hover:text-foreground")}>
          <span className="relative inline-flex">
            <Bell aria-hidden="true" className="size-4.5" strokeWidth={1.75} />
            {/* شارة Apple: في الزاوية العليا للجرس، وما فوق 9 يُكتب 9+ */}
            {total > 0 && (
              <span aria-hidden="true" dir="ltr" className="absolute -top-2 -right-2.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white tabular-nums ring-2 ring-white">
                {total > 9 ? "9+" : total}
              </span>
            )}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-1.5rem))] p-2">
        <p className="px-3 pt-2 pb-1 text-base font-bold">الإشعارات</p>
        {empty ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">لا توجد إشعارات الآن.</p>
        ) : (
          <ul className="space-y-0.5">
            {/* مثبّت أولاً: المهام التي تنتظر إنجازك */}
            {pendingTasks > 0 && (
              <li>
                <Link href="/tasks" onClick={close} className={cn(row, "bg-blue-50/60")}>
                  <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-500"><ListTodo className="size-4.5" /></span>
                  <span className="min-w-0 flex-1 text-sm font-semibold">{pendingTasksPhrase(pendingTasks)}</span>
                  <span className="inline-flex shrink-0 items-center text-xs font-medium text-primary">اذهب للمهام<ChevronLeft aria-hidden="true" className="size-3.5" /></span>
                </Link>
              </li>
            )}
            {unread.map((n) => (
              <li key={n.id}>
                <Link href={n.href || "/notifications"} onClick={() => read(n.id)} className={row}>
                  {n.kind === "task.assigned" || n.kind === "task.rescheduled"
                    ? <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600"><CalendarClock className="size-4" /></span>
                    : <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700"><CircleCheck className="size-4" /></span>}
                  <span className="min-w-0 flex-1 text-sm">{n.title}</span>
                  <span className="size-2 shrink-0 rounded-full bg-primary"><span className="sr-only">جديد</span></span>
                </Link>
              </li>
            ))}
            {groups.map((g) => (
              <li key={g.kind}>
                <Link href="/notifications" onClick={close} className={row}>
                  <span className="min-w-0 flex-1 text-sm">{g.label}</span>
                  <span className="min-w-6 shrink-0 rounded-full bg-secondary px-2 py-0.5 text-center text-xs font-semibold tabular-nums">{g.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-1 border-t border-border/40 pt-1">
          <Link href="/notifications" onClick={close} className="flex min-h-10 items-center justify-center rounded-2xl text-sm font-medium text-primary transition-colors hover:bg-primary/5">عرض كل الإشعارات</Link>
        </div>
      </PopoverContent>
    </Popover>
  );
}
