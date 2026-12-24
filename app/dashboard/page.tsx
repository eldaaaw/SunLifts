import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, Check, ChevronLeft, Moon, Sun, Sunset, CircleCheck, CircleCheckBig, ClipboardCheck, FileText, ReceiptText, Shield, WalletCards } from "lucide-react";
import { getDashboard } from "@/lib/dashboard";
import { money } from "@/lib/totals";
import { nowRiyadh, timeGreeting, todayRiyadh } from "@/lib/dates";
import { AppShell } from "@/components/app-shell";
import { btn } from "@/components/archive-ui";
import { DonutRing, LegendGrid } from "@/components/donut-chart";
import { YearSelect } from "@/components/year-select";
import { CONTRACT_STATES, PAYMENT_LABEL, QUOTE_LABEL, QUOTE_STATUSES, STATE_LABEL } from "@/lib/tracking-labels";
import { CSTATE_COLOR, OTHER_COLOR, PAY_COLOR, PAY_ORDER, QSTATUS, SECTOR_COLORS } from "@/lib/dashboard-palette";
import { DETAIL_PERM, DETAIL_SECTION, type DetailKind } from "@/lib/dashboard-details";
import { DetailCard } from "@/components/dashboard-detail-card";
import { pageGuard } from "@/lib/auth";
import { loadOnboarding } from "@/lib/onboarding";
import { OnboardingCard } from "@/components/onboarding-card";
import { can } from "@/lib/permissions";
import { ReportDialog } from "@/components/report-dialog";
import { allowedSections } from "@/lib/report-options";
import { inspectionStats } from "@/lib/inspections";
import { visitStats } from "@/lib/visits";
import { gregorianLabel, hijriLabel, supportDayPhrase, supportDaysLeft } from "@/lib/support-shift";
import { upcomingSupports } from "@/lib/civil-defense";
import { todayTaskProgress } from "@/lib/tasks";
import { InspectionStatCards, VisitStatCards } from "@/components/dashboard-stat-cards";
import { TicketSummaryCard } from "@/components/ticket-summary-card";
import { openTickets } from "@/lib/tickets-db";

export const dynamic = "force-dynamic";

const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
const BAR_H = 176; // ارتفاع منطقة الأعمدة بالبكسل
const arCount = (n: number, one: string, two: string, few: string, many: string) => (n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? few : many);
// تاريخ اليوم قصيراً لسطر التحية (يبقى سطراً واحداً على الجوال): الأحد، 18 أكتوبر
const weekdayLabel = (iso: string) =>
  new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Riyadh" }).format(new Date(`${iso}T12:00:00+03:00`));
// رابط «عرض الكل» في رأس القسم: نص هادئ بسهم، لا زر بارز
const viewAll = "press-feedback -me-2 inline-flex min-h-9 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-3 text-sm font-medium text-primary hover:bg-primary/5";
// ألوان السلسلتين: الأزرق للعقود والبنفسجي للعروض (لون العروض في بقية التطبيق)، مُتحقَّق منها لعمى الألوان
const CONTRACT_BAR = "bg-[#0284C7]";
const QUOTE_BAR = "bg-[#7c3aed]";
// زر التقرير إجراء أساسي ممتلئ؛ الأيقونة أول عنصر فتأتي يمين النص في RTL
const reportBtn = "press-feedback inline-flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl max-sm:flex-1 max-sm:px-3 max-sm:text-[13px] bg-primary px-4 text-sm font-semibold text-white shadow-sm hover:bg-[var(--primary-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

export const metadata: Metadata = { title: "ملخص الأعمال" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("dashboard.view");
  const sp = await searchParams;
  const today = todayRiyadh();
  const y = typeof sp.year === "string" ? Number(sp.year) : NaN;
  const year = Number.isInteger(y) && y > 2000 && y < 2200 ? y : Number(today.slice(0, 4));
  // أقسام أرقام المنشأة تُمنح لكل دور من إدارة الأدوار (والمدير يملكها كلها)، ولا تُحسب أرقامها لمن لا يرى أياً منها.
  // البطاقات التشغيلية (الترحيب ومهام اليوم، الزيارات، المعاينات) للجميع بصلاحياتهم المعتادة
  const showFinancial = can(me, "dashboard.financial"), showCharts = can(me, "dashboard.charts"), showExpiring = can(me, "dashboard.expiring");
  const [d, ins, visits, supports, progress, tickets] = await Promise.all([
    showFinancial || showCharts || showExpiring ? getDashboard(year, today) : Promise.resolve(null),
    can(me, "inspections.view") ? inspectionStats(today) : Promise.resolve(null),
    can(me, "visits.view") ? visitStats() : Promise.resolve(null),
    can(me, "contracts.view") ? upcomingSupports(today) : Promise.resolve([]),
    can(me, "tasks.view") ? todayTaskProgress(me.id, today) : Promise.resolve(null),
    can(me, "tickets.view") ? openTickets() : Promise.resolve([]),
  ]);
  // بطاقة أول تشغيل لمدير المنشأة حتى تكتمل خطواتها أو يخفيها (lib/onboarding.ts)
  const onboarding = me.isAdmin ? await loadOnboarding().catch(() => null) : null;
  // أيقونة بطاقة الترحيب لمن لا يملك صلاحية المهام، بوقت اليوم في الرياض: شمس صباحاً، غروب بعد الظهر، قمر ليلاً
  const hour = Number(nowRiyadh().time.slice(0, 2));
  const DayIcon = hour >= 5 && hour < 12 ? Sun : hour >= 12 && hour < 18 ? Sunset : Moon;
  const nextSupport = supports[0];
  // بطاقتا المساندة والبلاغات بعد بطاقات الزيارات الأربع: تملآن صفاً كاملاً (نصفين، أو بطاقة بعرض الصف) فلا تبقى خانات فارغة
  const opsExtra = (can(me, "contracts.view") ? 1 : 0) + (can(me, "tickets.view") ? 1 : 0);
  // الشبكة عمودان على الجوال وأربعة على الشاشة الواسعة: البطاقتان معاً تملآن صفاً، والواحدة تأخذ الصف كله
  const opsSpan = opsExtra === 2 ? "lg:col-span-2" : "col-span-2 lg:col-span-4";
  const max = d ? Math.max(1, ...d.months.flatMap((m) => [m.contractsValue, m.quotesValue])) : 1;
  const h = (v: number) => (v <= 0 ? 0 : Math.max(3, Math.round((v / max) * BAR_H)));
  const empty = !d || (d.contracts.count === 0 && d.quotes.count === 0);
  const sectors = (() => {
    if (!d) return [];
    const sorted = [...d.activities].sort((a, b) => b.count - a.count);
    const top = sorted.slice(0, SECTOR_COLORS.length).map((a, i) => ({ name: a.name, count: a.count, color: SECTOR_COLORS[i] }));
    const rest = sorted.slice(SECTOR_COLORS.length).reduce((t, a) => t + a.count, 0);
    return rest > 0 ? [...top, { name: "أخرى", count: rest, color: OTHER_COLOR }] : top;
  })();
  // البطاقة تفتح نافذة تفاصيلها لمن يملك صلاحية قائمتها، وإلا تبقى ثابتة
  const detail = (k: DetailKind) => { const sec = DETAIL_SECTION[k]; return (!sec || can(me, sec)) && can(me, DETAIL_PERM[k]) ? k : undefined; };

  const surface = "rounded-3xl bg-card p-6 shadow-[0_2px_10px_rgba(0,0,0,0.04)] ring-1 ring-inset ring-black/5";
  const kpi = `${surface} min-h-52`;
  const iconWell = "flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary";
  const statLabel = "text-sm font-medium text-muted-foreground";
  const statValue = "mt-5 text-start text-3xl font-bold tracking-tight tabular-nums md:text-4xl";
  const riyal = <span className="ms-1.5 text-sm font-normal text-slate-500">⃁</span>;
  // التقرير بالأقسام المسموحة لهذا الدور. يظهر داخل «ملخص الأعمال» وحده: من لا يرى الملخص (كالمندوب) لا يرى زر التقرير
  const reportSections = allowedSections("overview", (p) => can(me, p));
  const report = can(me, "reports.view") && reportSections.length > 0
    ? <ReportDialog kind="overview" baseQuery={`year=${year}`} sections={reportSections} label="تقرير حالة المنشأة (PDF)" scopeNote={`للسنة ${year}.`} icon triggerClassName={reportBtn} />
    : null;
  return (
    <AppShell active="dashboard" bare>
      <div className="min-h-[calc(100dvh-2.75rem)] bg-transparent px-4 py-8 md:px-6 md:py-10">
      <div className="mx-auto max-w-6xl space-y-8">
        {onboarding && !onboarding.dismissed && !onboarding.complete && <OnboardingCard o={onboarding} />}
        <header className="space-y-6">
          {/* بطاقة الترحيب (الواجهة الأولى): في البداية (يمين) التحية ثم التاريخ فقط، وفي النهاية (يسار) حلقة إنجاز اليوم —
              وهي وحدها المدخل إلى صفحة المهام. بقياس بطاقات الأقسام (rounded-3xl p-6)، بتدرّج خفيف من الأبيض إلى لون الهوية */}
          <div className="flex w-full items-center justify-between gap-6 overflow-hidden rounded-3xl bg-card bg-linear-to-l from-card to-primary/[0.05] p-6 shadow-[0_2px_10px_rgba(0,0,0,0.04)] ring-1 ring-inset ring-primary/10">
            <div className="flex min-w-0 flex-col items-start gap-1">
              <p className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">{me.displayName ? `${timeGreeting()}، ${me.displayName}` : timeGreeting()}</p>
              <p className="text-sm whitespace-nowrap text-muted-foreground">{weekdayLabel(today)}</p>
            </div>
            {progress ? (
              <TodayRing done={progress.done} total={progress.total} upcoming={progress.upcoming} />
            ) : (
              // بلا صلاحية المهام: شمس أو غروب أو قمر كبير شفاف يملأ المساحة (زخرفة فقط)
              <DayIcon aria-hidden="true" className="-my-4 hidden size-24 shrink-0 -rotate-12 text-primary/10 sm:block" strokeWidth={1.25} />
            )}
          </div>
          {d && (
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div>
              <h1 className="text-xl font-bold">ملخص الأعمال</h1>
              <p className="mt-1 max-w-2xl text-sm font-medium leading-6 text-muted-foreground">الأرقام من الوثائق المعتمدة فقط (النسخة الحالية لكل وثيقة)، وقيم العقود قبل الضريبة.</p>
            </div>
            {/* أدوات اللوحة في نهاية الرأس: السنة تتغير فوراً، والتقرير هو الإجراء الأساسي */}
            {/* على الجوال: السنة والتقرير في صف واحد بعرض الشاشة (التقرير يملأ الباقي) */}
            <div className="flex w-full flex-nowrap items-center gap-3 sm:w-auto">
              <YearSelect year={year} years={d.years.includes(year) ? d.years : [year, ...d.years]} />
              {report}
            </div>
          </div>
          )}
        </header>

        {(visits || can(me, "contracts.view") || can(me, "tickets.view")) && (
          <section aria-label="الزيارات الدورية" className={surface}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3"><span className={iconWell}><CalendarDays aria-hidden="true" className="size-6" strokeWidth={1.75} /></span><div className="min-w-0"><h2 className="text-lg font-bold">الزيارات الدورية</h2><p className={`${statLabel} truncate`}>ملخص زيارات الصيانة هذا الشهر</p></div></div>
              {visits && <Link href="/visits" className={viewAll} aria-label="عرض الزيارات"><span className="sm:hidden">الكل</span><span className="hidden sm:inline">عرض الزيارات</span><ChevronLeft aria-hidden="true" className="size-4" /></Link>}
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {visits && <VisitStatCards stats={visits} />}
              {can(me, "contracts.view") && (
                <DetailCard kind={detail("support")} year={year} title="المساندة" description="مواعيد المساندة القادمة ومبالغها."
                  label={nextSupport ? `المساندة: متبقي ${supportDayPhrase(supportDaysLeft(nextSupport.iso))}، ${hijriLabel(nextSupport.iso)} الموافق ${gregorianLabel(nextSupport.iso)}. اعرض المواعيد` : "المساندة: لا يوجد موعد مجدول. اعرض المواعيد"}
                  className={`flex h-28 flex-col justify-between rounded-2xl bg-[#B91C1C] p-4 text-start text-white ${opsSpan}`}>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/15"><Shield aria-hidden="true" className="size-4" strokeWidth={1.75} /></span>
                    <span className="truncate text-sm font-medium text-white/85">المساندة</span>
                  </span>
                  {nextSupport ? (
                    <span className="min-w-0">
                      <span className="block text-3xl leading-none font-bold tracking-tight tabular-nums">{supportDayPhrase(supportDaysLeft(nextSupport.iso))}</span>
                      <span className="mt-1 block truncate text-xs text-white/80">{gregorianLabel(nextSupport.iso)}</span>
                    </span>
                  ) : (
                    <span className="text-lg font-bold">لا يوجد موعد</span>
                  )}
                </DetailCard>
              )}
              {can(me, "tickets.view") && <TicketSummaryCard className={opsSpan} tickets={tickets} />}
            </dl>
          </section>
        )}

        {ins && (
          <section aria-label="معاينات المواقع" className={surface}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3"><span className={iconWell}><ClipboardCheck aria-hidden="true" className="size-6" strokeWidth={1.75} /></span><div className="min-w-0"><h2 className="text-lg font-bold">معاينات المواقع</h2><p className={`${statLabel} truncate`}>ملخص نشاط فريق المعاينات</p></div></div>
              <Link href="/inspections" className={viewAll} aria-label="عرض المعاينات"><span className="sm:hidden">الكل</span><span className="hidden sm:inline">عرض المعاينات</span><ChevronLeft aria-hidden="true" className="size-4" /></Link>
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <InspectionStatCards stats={ins} />
            </dl>
            {ins.reasons.length > 0 && (
              <p className="mt-4 text-sm text-muted-foreground">أبرز أسباب الرفض ({ins.rejected}): {ins.reasons.map((r) => `${r.reason} (${r.n})`).join(" · ")}</p>
            )}
          </section>
        )}

        {/* ---------- أرقام المنشأة: كل قسم بصلاحيته (ومن لا يرى منها شيئاً تنتهي لوحته بالبطاقات التشغيلية دون فراغات) ---------- */}
        {d && (<>
        {/* ---------- المؤشرات (البطاقات المالية) ---------- */}
        {showFinancial && <section aria-label="المؤشرات" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <DetailCard kind={detail("contracts")} year={year} className={kpi} title={`عقود الصيانة ${year}`} description="العقود المعتمدة غير الملغاة، الأحدث أولاً. القيم قبل الضريبة."
            label={`عقود الصيانة ${year}: ${d.contracts.count} ${arCount(d.contracts.count, "عقد", "عقدان", "عقود", "عقداً")} بقيمة ${money(d.contracts.value)} ريال. اعرض القائمة`}>
            <div className="flex items-center justify-between gap-3"><p className={statLabel}>عقود الصيانة {year}</p><span className={iconWell}><FileText aria-hidden="true" className="size-6" strokeWidth={1.75} /></span></div>
            <p className={statValue}><bdi dir="ltr">{money(d.contracts.value)}</bdi>{riyal}</p>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">العقود المعتمدة: <b className="text-foreground">{d.contracts.count}</b> · القيمة قبل الضريبة{d.cancelledInYear.count > 0 && <span> (دون {d.cancelledInYear.count} ملغاة)</span>}</p>
          </DetailCard>
          <DetailCard kind={detail("quotes")} year={year} className={kpi} title={`عروض الأسعار ${year}`} description="العروض المعتمدة بحالتها، الأحدث أولاً. القيم شاملة الضريبة."
            label={`عروض الأسعار ${year}: ${d.quotes.count} ${arCount(d.quotes.count, "عرض", "عرضان", "عروض", "عرضاً")}. اعرض القائمة`}>
            <div className="flex items-center justify-between gap-3"><p className={statLabel}>عروض الأسعار {year}</p><span className={iconWell}><ReceiptText aria-hidden="true" className="size-6" strokeWidth={1.75} /></span></div>
            <p className={statValue}><bdi dir="ltr">{money(d.quotes.value)}</bdi>{riyal}</p>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">عدد العروض: <b className="text-foreground">{d.quotes.count}</b> · شاملة الضريبة (<span className="tabular-nums text-foreground" dir="ltr">{money(d.quotes.withVat)}</span> ⃁)</p>
          </DetailCard>
          <DetailCard kind={detail("active")} year={year} className={kpi} title="عقود فعّالة سارية اليوم" description="العقود الفعّالة التي لم تنتهِ مدتها، الأقرب انتهاءً أولاً."
            label={`عقود فعّالة سارية اليوم: ${d.active.count}. اعرض القائمة`}>
            <div className="flex items-center justify-between gap-3"><p className={statLabel}>عقود فعّالة سارية اليوم</p><span className={iconWell}><CircleCheckBig aria-hidden="true" className="size-6" strokeWidth={1.75} /></span></div>
            <p className={statValue}>{d.active.count}</p>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">بقيمة <span className="tabular-nums text-foreground" dir="ltr">{money(d.active.value)}</span> ⃁</p>
          </DetailCard>
          <DetailCard kind={detail("commissions")} year={year} className={kpi} title="عمولات المناديب" description="الرصيد المحفوظ لكل مندوب، الأعلى أولاً."
            label={`عمولات محفوظة للمناديب: ${money(Math.max(0, d.commissions.balance))} ريال. اعرض التفاصيل`}>
            <div className="flex items-center justify-between gap-3"><p className={statLabel}>عمولات محفوظة للمناديب</p><span className={iconWell}><WalletCards aria-hidden="true" className="size-6" strokeWidth={1.75} /></span></div>
            <p className={`${statValue} text-foreground`}><bdi dir="ltr">{money(Math.max(0, d.commissions.balance))}</bdi>{riyal}</p>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">الإجمالي: <span className="tabular-nums text-foreground" dir="ltr">{money(d.commissions.total)}</span> ⃁ · المُسلّم: <span className="tabular-nums text-foreground" dir="ltr">{money(d.commissions.paid)}</span> ⃁</p>
          </DetailCard>
        </section>}


        {/* ---------- حالة السداد وحالة العقود والأنشطة ---------- */}
        {/* صف الحالات: بنية واحدة لكل البطاقات (رأس ثابت، جسم في المنتصف، مفتاح بارتفاع ثابت في الأسفل)
            فتتساوى المساحة وتتحاذى المخططات والأرقام والمفاتيح عبر الصف */}
        {showCharts && <section aria-label="السداد والحالات" className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {/* البطاقة كلها تفتح التفاصيل، فالمفتاح بلا روابط (روابط القوائم المرشّحة داخل النافذة) */}
          <StatusCard className={surface} title="حالة السداد" subtitle="العقود المعتمدة غير الملغاة"
            detail={{ kind: detail("payments"), year, description: "العقود حسب حالة السداد، غير المسدَّد أولاً." }}
            legend={<LegendGrid cols={1} items={PAY_ORDER.map((k) => ({
              key: k, label: `${PAYMENT_LABEL[k]} (${d.payments[k].count})`, color: PAY_COLOR[k], dim: d.payments[k].count === 0,
              title: `${PAYMENT_LABEL[k]}: ${d.payments[k].count} · ${money(d.payments[k].value)} ⃁`,
              value: <><bdi dir="ltr" className="font-medium">{money(d.payments[k].value)}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span></>,
            }))} />}>
            {/* الشرائح بالمبالغ، والمنتصف المبلغ قيد التحصيل (يصغر الخط إن طال الرقم) */}
            <DonutRing label="حالة السداد بالمبالغ"
              slices={PAY_ORDER.map((k) => ({ key: k, label: PAYMENT_LABEL[k], count: d.payments[k].value, color: PAY_COLOR[k], title: `${PAYMENT_LABEL[k]}: ${money(d.payments[k].value)} ⃁ (${d.payments[k].count})` }))}
              center={(() => {
                const amount = Math.round(d.payments.outstanding).toLocaleString("en-US");
                return (
                  <>
                    <span className="text-[11px] text-muted-foreground">قيد التحصيل</span>
                    <bdi dir="ltr" className={`mt-0.5 font-bold leading-none tracking-tight tabular-nums ${amount.length > 9 ? "text-base" : amount.length > 6 ? "text-xl" : "text-2xl"} text-foreground`}>{amount}</bdi>
                    <span className="mt-0.5 text-xs text-muted-foreground">⃁ شامل الضريبة</span>
                  </>
                );
              })()} />
          </StatusCard>

          <StatusCard className={surface} title="حالة العقود" subtitle="كل العقود المعتمدة"
            detail={{ kind: detail("states"), year, description: "كل العقود المعتمدة حسب حالتها." }}
            legend={<LegendGrid items={CONTRACT_STATES.map((k) => ({
              key: k, label: STATE_LABEL[k], value: d.states[k].count, color: CSTATE_COLOR[k], dim: d.states[k].count === 0,
              title: `${STATE_LABEL[k]}: ${d.states[k].count} · ${money(d.states[k].value)} ⃁`,
            }))} />}>
            <DonutRing label="حالة العقود" unit={(n) => arCount(n, "عقد", "عقدان", "عقود", "عقداً")}
              slices={CONTRACT_STATES.map((k) => ({ key: k, label: STATE_LABEL[k], count: d.states[k].count, color: CSTATE_COLOR[k], title: `${STATE_LABEL[k]}: ${d.states[k].count} · ${money(d.states[k].value)} ⃁` }))} />
          </StatusCard>

          <StatusCard className={surface} title="حالة عروض الأسعار" subtitle={`عروض ${d.year}${d.approvalRate === null ? "" : ` · نسبة التعميد ${Math.round(d.approvalRate * 100)}%`}`}
            detail={{ kind: detail("quoteStatuses"), year, description: `عروض ${d.year} حسب حالتها، والقيم شاملة الضريبة.` }}
            legend={<LegendGrid items={QUOTE_STATUSES.map((k) => ({
              key: k, label: QSTATUS[k].short, value: d.quoteStatuses[k].count, color: QSTATUS[k].color, dim: d.quoteStatuses[k].count === 0,
              title: `${QUOTE_LABEL[k]}: ${d.quoteStatuses[k].count} · ${money(d.quoteStatuses[k].withVat)} ⃁ شامل الضريبة`,
            }))} />}>
            <DonutRing label={`حالة عروض الأسعار ${d.year}`} unit={(n) => arCount(n, "عرض", "عرضان", "عروض", "عرضاً")}
              slices={QUOTE_STATUSES.map((k) => ({ key: k, label: QSTATUS[k].short, count: d.quoteStatuses[k].count, color: QSTATUS[k].color, title: `${QUOTE_LABEL[k]}: ${d.quoteStatuses[k].count} · ${money(d.quoteStatuses[k].withVat)} ⃁` }))} />
          </StatusCard>

          <StatusCard className={surface} title="العقود حسب النشاط" subtitle={`عقود ${d.year} حسب نشاط المنشأة`}
            detail={{ kind: sectors.length > 0 ? detail("activities") : undefined, year, description: `عقود ${d.year} مجمّعة حسب نشاط المنشأة.` }}
            legend={sectors.length > 0 && <LegendGrid items={sectors.map((x) => ({ key: x.name, label: x.name, value: x.count, color: x.color, title: `${x.name}: ${x.count}` }))} />}>
            {sectors.length === 0 ? (
              <p className="text-center text-sm leading-6 text-muted-foreground">اكتب «نشاط المنشأة» (فندق، سكني …) في بيانات العقد ليظهر التوزيع هنا.</p>
            ) : (
              <DonutRing label={`العقود حسب النشاط ${d.year}`} unit={(n) => arCount(n, "عقد", "عقدان", "عقود", "عقداً")}
                slices={sectors.map((x) => ({ key: x.name, label: x.name, count: x.count, color: x.color }))} />
            )}
          </StatusCard>
        </section>}

        {(showCharts || showExpiring) && <div className={`grid gap-4 ${showCharts && showExpiring ? "lg:grid-cols-[2fr_1fr]" : ""}`}>
          {/* ---------- الرسم الشهري (الرسوم البيانية) ---------- */}
          {showCharts && <section className={surface} aria-labelledby="chart-h">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="chart-h" className="text-lg font-bold">القيمة الشهرية {year}</h2>
              <ul className="flex gap-4 text-xs font-medium" aria-hidden>
                <li className="flex items-center gap-1.5 text-muted-foreground"><span className={`inline-block size-2.5 rounded-[3px] ${CONTRACT_BAR}`} /> عقود</li>
                <li className="flex items-center gap-1.5 text-muted-foreground"><span className={`inline-block size-2.5 rounded-[3px] ${QUOTE_BAR}`} /> عروض أسعار</li>
              </ul>
            </div>
            {empty ? (
              <p className="py-16 text-center text-sm text-muted-foreground">لا توجد وثائق معتمدة في {year}.</p>
            ) : (
              <>
                <div className="relative mt-4">
                  <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between" style={{ height: BAR_H }}>
                    {[0, 1, 2, 3].map((line) => <div key={line} className={`border-b ${line === 3 ? "border-border" : "border-border/40"}`} />)}
                  </div>
                  <div className="relative grid grid-cols-12" aria-hidden>
                    {d.months.map((m, i) => (
                      // الشهر كله منطقة تمرير (أكبر من العمود)، ويظهر فوقه ملخص القيمتين
                      <div key={m.month} className="group relative flex flex-col items-center gap-2">
                        <div className="flex w-full items-end justify-center gap-0.5 rounded-lg transition-colors group-hover:bg-secondary/60" style={{ height: BAR_H }}>
                          <div className={`w-2 rounded-t-[4px] sm:w-3.5 ${CONTRACT_BAR}`} style={{ height: h(m.contractsValue) }} />
                          <div className={`w-2 rounded-t-[4px] sm:w-3.5 ${QUOTE_BAR}`} style={{ height: h(m.quotesValue) }} />
                        </div>
                        <span className="text-xs text-muted-foreground"><span className="sm:hidden">{m.month}</span><span className="hidden sm:inline">{MONTHS[m.month - 1]}</span></span>
                        <div className={`pointer-events-none absolute bottom-full z-10 mb-1 w-max rounded-xl bg-white px-3 py-2 text-xs opacity-0 shadow-lg ring-1 ring-black/10 transition-opacity group-hover:opacity-100 ${i < 2 ? "start-0" : i > 9 ? "end-0" : "start-1/2 translate-x-1/2"}`}>
                          <p className="mb-1 font-semibold text-foreground">{MONTHS[m.month - 1]}</p>
                          <p className="flex items-center gap-1.5 text-muted-foreground"><span className={`size-2 rounded-[2px] ${CONTRACT_BAR}`} />عقود <bdi dir="ltr" className="ms-auto ps-3 font-medium tabular-nums text-foreground">{money(m.contractsValue)}</bdi></p>
                          <p className="flex items-center gap-1.5 text-muted-foreground"><span className={`size-2 rounded-[2px] ${QUOTE_BAR}`} />عروض <bdi dir="ltr" className="ms-auto ps-3 font-medium tabular-nums text-foreground">{money(m.quotesValue)}</bdi></p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                {/* نسخة نصية لقارئات الشاشة */}
                <div className="sr-only"><table>
                  <caption>القيمة الشهرية {year}</caption>
                  <thead><tr><th>الشهر</th><th>عدد العقود</th><th>قيمة العقود</th><th>عدد العروض</th><th>قيمة العروض</th></tr></thead>
                  <tbody>{d.months.map((m) => <tr key={m.month}><td>{MONTHS[m.month - 1]}</td><td>{m.contracts}</td><td>{m.contractsValue}</td><td>{m.quotes}</td><td>{m.quotesValue}</td></tr>)}</tbody>
                </table></div>
              </>
            )}
          </section>}

          {/* ---------- عقود تنتهي قريباً (تنبيهات العقود): بطاقة واحدة بطول بطاقة الرسم المجاورة ---------- */}
          {showExpiring && <section aria-labelledby="expiring-h" className={`${surface} flex h-full flex-col`}>
            <h2 id="expiring-h" className="text-lg font-semibold">عقود تنتهي خلال 60 يوماً</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{d.expiring.length === 0 ? "لا شيء يحتاج تجديداً الآن" : `${d.expiring.length} ${d.expiring.length === 1 ? "عقد" : d.expiring.length === 2 ? "عقدان" : d.expiring.length <= 10 ? "عقود" : "عقداً"} تحتاج متابعة التجديد`}</p>
            {/* على الشاشات الواسعة لا تمدّ القائمةُ الصفَّ: تملأ ارتفاع بطاقة الرسم وتتمرر إن طالت */}
            <div className="mt-3 flex-1 lg:relative lg:min-h-48">
              {d.expiring.length === 0 ? (
                <div className="flex h-full min-h-40 flex-col items-center justify-center gap-2 rounded-2xl bg-emerald-50/60 p-4 text-center text-sm font-medium text-emerald-700 lg:absolute lg:inset-0">
                  <CircleCheck aria-hidden className="size-6" strokeWidth={1.75} />
                  لا توجد عقود قاربت على الانتهاء.
                </div>
              ) : (
                <ul className="divide-y divide-border/50 lg:absolute lg:inset-0 lg:overflow-y-auto lg:overscroll-contain">
                  {d.expiring.map((e) => (
                    <li key={e.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                      <div className="min-w-0">
                        <Link href={`/documents/${e.id}`} className={btn.link} dir="ltr">{e.serial}</Link>
                        <p className="truncate text-muted-foreground">{e.client}</p>
                      </div>
                      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${e.daysLeft <= 30 ? "bg-amber-100 text-amber-900" : "bg-primary/10 text-accent-foreground"}`}>
                        {e.daysLeft === 0 ? "ينتهي اليوم" : `بعد ${e.daysLeft} يوماً`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>}
        </div>}
        </>)}

      </div>
      </div>
    </AppShell>
  );
}

/**
 * بطاقة صف الحالات: رأس بارتفاع ثابت، جسم يملأ الوسط ومحتواه في المنتصف عمودياً،
 * ومنطقة مفتاح بارتفاع ثابت مثبّتة في الأسفل (تكفي ثلاثة أسطر) حتى لو كانت فارغة.
 */
function StatusCard({ className, title, subtitle, detail, legend, children }: {
  className: string; title: string; subtitle: string; detail: { kind?: DetailKind; year: number; description: string }; legend?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <DetailCard {...detail} title={title} label={`${title}: اعرض التفاصيل`} className={`${className} flex h-full flex-col`}>
      {/* رأس بارتفاع ثابت وسطر واحد لكل نص: لو التفّ عنوان فرعي لنزلت حلقته عن حلقات الصف */}
      <div className="h-12">
        <h2 className="truncate text-lg font-semibold leading-tight text-foreground">{title}</h2>
        <p title={subtitle} className="mt-1 truncate text-xs text-muted-foreground">{subtitle}</p>
      </div>
      <div className="flex flex-1 flex-col justify-center py-5">{children}</div>
      {/* الارتفاع الثابت على محتوى المفتاح نفسه (ثلاثة أسطر)، لا على الحاوية بحشوتها */}
      <div className="border-t border-border/50 pt-4">
        <div className="flex min-h-[5.5rem] flex-col justify-end">{legend}</div>
      </div>
    </DetailCard>
  );
}

/**
 * حلقة المهام، وهي المدخل إلى صفحة المهام: كم أنجزت اليوم من مهامك المفتوحة (ومنها القادمة فور إسنادها).
 * الرابط يشمل الحلقة والنسبة والعنوان معاً. بلا مهام: حلقة مكتملة باهتة وعلامة صح
 */
function TodayRing({ done, total, upcoming }: { done: number; total: number; upcoming: number }) {
  const R = 40, C = 2 * Math.PI * R;
  const soon = upcoming === 1 ? "منها مهمة قادمة" : upcoming === 2 ? "منها مهمتان قادمتان" : upcoming > 2 ? `منها ${upcoming} ${upcoming <= 10 ? "مهام قادمة" : "مهمة قادمة"}` : "";
  const label = total ? `أنجزت ${done} من ${total} مهام (${Math.round((done / total) * 100)}%)${soon ? `، ${soon}` : ""}. اذهب للمهام` : "لا مهام. اذهب للمهام";
  return (
    <Link href="/tasks" aria-label={label} title={total ? `أنجزت ${done} من ${total}${soon ? ` · ${soon}` : ""}` : "لا مهام"}
      className="group flex shrink-0 cursor-pointer flex-col items-center justify-center rounded-2xl transition-transform hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary active:scale-95 motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100">
      <span className="relative size-20 sm:size-24">
        {/* المسار باهت بلون الهوية، والتقدم يبدأ من الأعلى ويمتلئ مع عقارب الساعة */}
        <svg viewBox="0 0 100 100" className="size-full -rotate-90" aria-hidden="true">
          <circle cx="50" cy="50" r={R} fill="none" strokeWidth="9" className="stroke-primary/10 transition-colors group-hover:stroke-primary/15" />
          {done > 0 && (
            <circle cx="50" cy="50" r={R} fill="none" strokeWidth="9" strokeLinecap="round" className="stroke-primary transition-[stroke-dashoffset] duration-700 motion-reduce:transition-none"
              strokeDasharray={C} strokeDashoffset={C * (1 - done / total)} />
          )}
        </svg>
        <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-lg font-bold tabular-nums text-foreground">
          {total ? <bdi dir="ltr">{done}/{total}</bdi> : <Check className="size-6 text-primary/60" strokeWidth={2.5} />}
        </span>
      </span>
      <span aria-hidden="true" className="mt-2 text-center text-xs text-muted-foreground">{total ? "مهامي" : "لا مهام"}</span>
      {upcoming > 0 && <span aria-hidden="true" className="mt-0.5 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">{soon}</span>}
    </Link>
  );
}
