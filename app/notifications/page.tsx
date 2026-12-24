import type { Metadata } from "next";
import { pageGuard } from "@/lib/auth";
import { getNotices, QUOTE_STALE_DAYS, type Notice } from "@/lib/notifications";
import { can } from "@/lib/permissions";
import { money } from "@/lib/totals";
import { slashDate, todayRiyadh } from "@/lib/dates";
import { AppShell } from "@/components/app-shell";
import { NoticeActions } from "@/components/notice-actions";
import { UserNotices } from "@/components/user-notices";
import { listUserNotifications } from "@/lib/user-notifications";
import { countPendingTasks } from "@/lib/tasks";
import { pendingTasksPhrase } from "@/lib/task-labels";
import Link from "next/link";
import { ChevronLeft, ListTodo } from "lucide-react";
import { btn, ui } from "@/components/archive-ui";
import { CD_REMIND_DAYS } from "@/lib/tracking-labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "الإشعارات" };

/** عدد الأيام بصيغة عربية صحيحة */
const days = (n: number) => (n === 1 ? "يوم" : n === 2 ? "يومان" : n <= 10 ? `${n} أيام` : `${n} يوماً`);

function Card({ n, canPay, canTrack, canInspect }: { n: Notice; canPay: boolean; canTrack: boolean; canInspect: boolean }) {
  const late = n.kind === "inspection" ? n.overdueDays > 0 : n.kind === "quote_sent" ? n.ageDays >= QUOTE_STALE_DAYS : n.kind === "civil_defense" ? n.overdueDays > 0 : n.ageDays >= 30;
  return (
    <li className={`${ui.card} p-4 ${late ? "border-amber-400" : ""}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <a href={n.kind === "inspection" ? `/inspections/${n.rootId}` : `/documents/${n.docId}`} className={`${btn.link} text-base`}>{n.serial ?? "—"} · {n.client}</a>
        {n.kind !== "inspection" && <span className="text-sm tabular-nums" dir="ltr">{money(n.amount)}</span>}
      </div>
      <p className="mt-1 text-sm text-[var(--brand-muted)]">
        {n.kind === "unpaid" && <>لم يُسدَّد منذ {n.ageDays} يوماً من تاريخ الإصدار{n.dueOn ? ` · تذكير محدد ${slashDate(n.dueOn)}` : ""}</>}
        {n.kind === "civil_defense" && <>رُفعت المعاملة في الدفاع المدني {slashDate(n.since)}{n.cdRef ? ` (رقم ${n.cdRef})` : ""} ولم يُسدَّد العقد · {n.overdueDays > 0 ? `تأخرت المتابعة ${n.overdueDays} يوماً` : "حان موعد المتابعة"}</>}
        {n.kind === "inspection" && <>{n.overdueDays > 0 ? `فات موعد المعاينة منذ ${days(n.overdueDays)} (${slashDate(n.since)})` : n.since === todayRiyadh() ? "معاينة اليوم" : `معاينة غداً ${slashDate(n.since)}`}</>}
        {n.kind === "quote_sent" && <>أُرسل منذ {n.ageDays} يوماً ولم يُعمَّد بعد{n.ageDays >= QUOTE_STALE_DAYS ? " — تأخر" : ""}</>}
      </p>
      {n.note && <p className="mt-1 text-sm">{n.note}</p>}
      {n.kind === "inspection" && canInspect && <NoticeActions kind="inspection" rootId={n.rootId} />}
      {((n.kind !== "quote_sent" && n.kind !== "inspection" && canPay) || (n.kind === "quote_sent" && canTrack)) && <NoticeActions kind={n.kind} rootId={n.rootId} amount={n.amount} />}
    </li>
  );
}

function Section({ title, hint, items, canPay, canTrack, canInspect }: { title: string; hint?: string; items: Notice[]; canPay: boolean; canTrack: boolean; canInspect: boolean }) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-2">
      <h2 className="font-bold">{title} ({items.length})</h2>
      {hint && <p className="text-sm text-[var(--brand-muted)]">{hint}</p>}
      <ul className="space-y-3">{items.map((n) => <Card key={n.kind + n.rootId} n={n} canPay={canPay} canTrack={canTrack} canInspect={canInspect} />)}</ul>
    </section>
  );
}

export default async function NotificationsPage() {
  const me = await pageGuard();
  const today = todayRiyadh();
  const [{ active, scheduled }, mine, pendingTasks] = await Promise.all([getNotices(me, today), listUserNotifications(me.id), can(me, "tasks.view") ? countPendingTasks(me.id) : Promise.resolve(0)]);
  const by = (k: Notice["kind"]) => active.filter((n) => n.kind === k);
  const canPay = can(me, "payments.manage"), canTrack = can(me, "quotes.track"), canInspect = can(me, "inspections.edit");
  return (
    <AppShell active="notifications">
      <div className="space-y-6">
        <header>
          <h1 className="type-large-title">الإشعارات</h1>
          <p className="mt-1 text-sm text-[var(--brand-muted)]">إشعاراتك، وتنبيهات تُحسب لحظياً من حالات العقود والعروض (يختفي التنبيه تلقائياً عند معالجة السبب: سداد، تعميد…).</p>
        </header>
        {/* مثبّت أولاً: المهام التي تنتظر إنجازك (يبقى حتى تُنجز) */}
        {pendingTasks > 0 && (
          <Link href="/tasks" className="flex items-center gap-3 rounded-3xl bg-white p-4 shadow-sm ring-1 ring-black/5 transition-colors hover:bg-muted/40">
            <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-500"><ListTodo className="size-5" /></span>
            <span className="min-w-0 flex-1 font-semibold">{pendingTasksPhrase(pendingTasks)}</span>
            <span className="inline-flex shrink-0 items-center text-sm font-medium text-primary">اذهب للمهام<ChevronLeft aria-hidden="true" className="size-4" /></span>
          </Link>
        )}
        {/* إشعاراتك (مثل إنجاز مهمة أسندتَها): تُعلَّم مقروءة عند فتح الصفحة */}
        <UserNotices items={mine} />
        {active.length === 0 && mine.length === 0 && pendingTasks === 0 && <div className="rounded-lg border border-dashed border-[var(--brand-border)] bg-card p-10 text-center font-semibold">لا توجد تنبيهات اليوم</div>}
        <Section title="متابعة الدفاع المدني — عقود غير مسدَّدة" hint={`تذكير كل ${CD_REMIND_DAYS} أيام من رفع المعاملة حتى السداد.`} items={by("civil_defense")} canPay={canPay} canTrack={canTrack} canInspect={canInspect} />
        <Section title="معاينات اليوم والقادمة والمتأخرة" hint="معاينات مجدولة موعدها اليوم أو غداً أو فات. أنهِ المعاينة من «تنفيذ المعاينة» ليختفي التنبيه." items={by("inspection")} canPay={canPay} canTrack={canTrack} canInspect={canInspect} />
        <Section title="عقود لم يتم سدادها" items={by("unpaid")} canPay={canPay} canTrack={canTrack} canInspect={canInspect} />
        <Section title="عروض أُرسلت ولم تُعمَّد" items={by("quote_sent")} canPay={canPay} canTrack={canTrack} canInspect={canInspect} />
        {scheduled.length > 0 && (
          <section className="space-y-2">
            <h2 className="font-bold">تذكيرات قادمة ({scheduled.length})</h2>
            <ul className={`${ui.card} divide-y divide-[var(--brand-border)]`}>
              {scheduled.map((n) => (
                <li key={n.kind + n.rootId} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                  <a href={n.kind === "inspection" ? `/inspections/${n.rootId}` : `/documents/${n.docId}`} className={btn.link}>{n.serial} · {n.client}</a>
                  <span className="text-[var(--brand-muted)]">{n.kind === "civil_defense" ? "متابعة الدفاع المدني" : n.kind === "inspection" ? "موعد المعاينة" : "تذكير السداد"} في <span className="tabular-nums" dir="ltr">{slashDate(n.dueOn ?? "")}</span></span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </AppShell>
  );
}
