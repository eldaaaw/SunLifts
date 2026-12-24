"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, Check, ChevronRight } from "lucide-react";
import type { Task } from "@/lib/tasks";

const DAY = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Riyadh" });
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date(iso));

/** أرشيف المهام: المكتملة منذ أكثر من 72 ساعة، مجمّعة بيوم الإنجاز. إلغاء الدائرة يعيد فتح المهمة فتعود إلى لوحة المهام */
export function TasksArchive({ tasks, total }: { tasks: Task[]; total: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const groups = new Map<string, Task[]>();
  for (const t of tasks) { const k = dayKey(t.doneAt!); groups.set(k, [...(groups.get(k) ?? []), t]); }

  async function reopen(t: Task) {
    setBusy(t.id);
    try {
      const res = await fetch(`/api/tasks/${t.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done: false }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
      toast.success(`أُعيد فتح: ${t.title}`, { description: "عادت المهمة إلى لوحة المهام." });
      router.refresh();
    } catch (x) { toast.error(x instanceof Error ? x.message : "تعذّر الحفظ"); }
    finally { setBusy(null); }
  }

  return (
    <div className="space-y-6">
      <Link href="/tasks" className="-ms-1 inline-flex min-h-9 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline">
        <ChevronRight aria-hidden="true" className="size-4" />المهام
      </Link>
      <header>
        <h1 className="type-large-title">أرشيف المهام</h1>
        <p className="mt-1 text-sm text-muted-foreground">المهام المكتملة منذ أكثر من 72 ساعة. ألغِ علامة الإنجاز لإعادة فتح المهمة.</p>
      </header>

      {tasks.length === 0 ? (
        <div className="flex flex-col items-center rounded-3xl bg-white px-4 py-12 text-center shadow-sm ring-1 ring-black/5">
          <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-secondary text-muted-foreground"><Archive className="size-5" /></span>
          <p className="mt-3 font-semibold">الأرشيف فارغ</p>
          <p className="mt-1 text-sm text-muted-foreground">تنتقل المهام المكتملة إلى هنا بعد 72 ساعة من إنجازها.</p>
        </div>
      ) : (
        <div className="space-y-8 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5 sm:p-6">
          {[...groups].map(([day, list]) => (
            <section key={day} aria-labelledby={`day-${day}`}>
              <h2 id={`day-${day}`} className="mb-3 border-b border-border/40 pb-2 text-sm font-bold text-muted-foreground">{DAY.format(new Date(`${day}T12:00:00+03:00`))}</h2>
              <ul className="space-y-0.5">
                {list.map((t) => (
                  <li key={t.id} className="flex items-start gap-3 rounded-xl p-3 transition-colors hover:bg-muted/50">
                    <button type="button" role="checkbox" aria-checked="true" aria-label={`إعادة فتح: ${t.title}`} disabled={busy === t.id} onClick={() => reopen(t)}
                      className="relative mt-0.5 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border border-primary bg-primary text-white transition-opacity after:absolute after:-inset-3 after:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50">
                      <Check aria-hidden="true" className="size-3" strokeWidth={3} />
                    </button>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-base font-medium text-muted-foreground">{t.title}</span>
                      <span className="text-sm text-muted-foreground">
                        {[
                          t.doneByName && `أنجزها ${t.doneByName}`,
                          t.contractSerial ? `عقد ${t.contractSerial}${t.clientName ? ` · ${t.clientName}` : ""}` : t.clientName,
                          t.assignees.length > 0 && `المسؤول: ${t.assignees.map((a) => a.name).join("، ")}`,
                        ].filter(Boolean).join(" • ")}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {total > tasks.length && <p className="text-center text-sm text-muted-foreground">يُعرض أحدث {tasks.length} من {total} مهمة مؤرشفة.</p>}
        </div>
      )}
    </div>
  );
}
