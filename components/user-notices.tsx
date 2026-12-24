"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, CircleCheck } from "lucide-react";
import type { UserNotification } from "@/lib/user-notifications";

const REL = new Intl.RelativeTimeFormat("ar", { numeric: "auto" });
/** «قبل 5 دقائق»، «أمس»… */
function ago(iso: string) {
  const s = (Date.parse(iso) - Date.now()) / 1000;
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [[60, "second"], [3600, "minute"], [86400, "hour"], [604800, "day"], [Infinity, "week"]];
  const div: Record<string, number> = { second: 1, minute: 60, hour: 3600, day: 86400, week: 604800 };
  const [, unit] = steps.find(([lim]) => Math.abs(s) < lim)!;
  return REL.format(Math.round(s / div[unit]), unit);
}

/**
 * الإشعارات الشخصية. عند فتح الصفحة تُعلَّم غير المقروءة مقروءةً (في الخادم) ويتحدث عدّاد الجرس،
 * وتبقى النقطة الزرقاء ظاهرة على الجديد طوال هذه الزيارة.
 */
export function UserNotices({ items }: { items: UserNotification[] }) {
  const router = useRouter();
  const [fresh] = useState(() => new Set(items.filter((n) => !n.read).map((n) => n.id)));
  useEffect(() => {
    if (!fresh.size) return;
    void fetch("/api/notifications/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [...fresh] }) })
      .then((r) => { if (r.ok) router.refresh(); });
  }, [fresh, router]);

  if (items.length === 0) return null;
  return (
    <section aria-labelledby="my-notices" className="space-y-2">
      <h2 id="my-notices" className="font-bold">إشعاراتك{fresh.size > 0 && <span className="ms-2 text-sm font-semibold text-primary">{fresh.size} جديد</span>}</h2>
      <ul className="divide-y divide-border/40 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
        {items.map((n) => {
          const isNew = fresh.has(n.id);
          const body = (
            <>
              {n.kind === "task.assigned" || n.kind === "task.rescheduled"
                ? <span aria-hidden="true" className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600"><CalendarClock className="size-4" /></span>
                : <span aria-hidden="true" className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700"><CircleCheck className="size-4" /></span>}
              <span className="min-w-0 flex-1">
                <span className={isNew ? "font-semibold" : ""}>{n.title}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground" suppressHydrationWarning>{ago(n.createdAt)}</span>
              </span>
              {isNew && <span className="mt-2 size-2 shrink-0 rounded-full bg-primary"><span className="sr-only">جديد</span></span>}
            </>
          );
          return (
            <li key={n.id}>
              {n.href
                ? <Link href={n.href} className="flex items-start gap-3 px-4 py-3 text-sm transition-colors hover:bg-muted/50">{body}</Link>
                : <div className="flex items-start gap-3 px-4 py-3 text-sm">{body}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
