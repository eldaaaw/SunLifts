import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUserForPage } from "@/lib/auth";
import { noticeSummary, type NoticeSummary } from "@/lib/notifications";
import { canAny, LIBRARY_VIEW, type Perm } from "@/lib/permissions";
import { tvToken } from "@/lib/tv-board";
import { todayRiyadh } from "@/lib/dates";
import { companyBrand, companyStatus } from "@/lib/company";
import { gapsText } from "@/lib/company-identity";
import { needsPhoneVerification } from "@/lib/recovery";
import { DesktopAccountMenu } from "./account-actions";
import { AppNavigation, DesktopTopNavigation, NavigationSectionProvider, type ActiveSection, type NavigationGroup, type NavigationItem } from "./app-navigation";
import Image from "next/image";
import { Settings } from "lucide-react";
import { Footer } from "./footer";
import { NotificationsPopover } from "./notifications-popover";
import { PageTransition } from "./page-transition";

type NavEntry = NavigationItem & { perms: Perm[] };
/**
 * الشريط العلوي: مجموعات منسدلة بدل صف الروابط (من اليمين بعد الشعار). «الرئيسية» يقوم بها الشعار، و«الإدارة» زر الإعدادات.
 *  - المكتبة مجموعة مستقلة عن عروض الأسعار (بنود التسعير والتركيبات).
 *  - كل رابط بصلاحيته، والمجموعة التي لا يُسمح بشيء منها لا تظهر.
 * شريط الجوال السفلي يأخذ الروابط نفسها مسطّحة («الرئيسية» تبويب فيه، والبقية في «المزيد»).
 */
const GROUPS: { key: string; label: string; items: NavEntry[] }[] = [
  { key: "sales", label: "المبيعات", items: [
    { key: "clients", href: "/clients", label: "العملاء", shortLabel: "العملاء", perms: ["clients.manage"] },
    { key: "quotes", href: "/quotes", label: "عروض الأسعار", shortLabel: "العروض", perms: ["quotes.view"] },
    { key: "contracts", href: "/contracts", label: "العقود", shortLabel: "العقود", perms: ["contracts.view"] },
    { key: "agents", href: "/agents", label: "المناديب والعمولات", shortLabel: "المناديب", perms: ["agents.view"] },
  ] },
  // المالية: المطالبات والتحصيلات (لمن يدير السداد)، والفواتير الضريبية للمشتريات والمصروفات، والرواتب
  { key: "finance", label: "المالية", items: [
    { key: "finance", href: "/finance", label: "المطالبات المالية", shortLabel: "المطالبات", perms: ["payments.manage"] },
    { key: "aging", href: "/finance/aging", label: "أعمار الذمم", shortLabel: "الأعمار", perms: ["payments.manage"] },
    { key: "tax-invoices", href: "/finance/tax-invoices", label: "الفواتير الضريبية", shortLabel: "الفواتير", perms: ["purchases.view"] },
    { key: "payroll", href: "/finance/payroll", label: "الرواتب", shortLabel: "الرواتب", perms: ["payroll.view"] },
    { key: "accounts", href: "/finance/accounts", label: "الحسابات والعهد", shortLabel: "الحسابات", perms: ["accounts.view"] },
  ] },
  { key: "operations", label: "العمليات", items: [
    { key: "visits", href: "/visits", label: "الزيارات الدورية", shortLabel: "الزيارات", perms: ["visits.view"] },
    { key: "pm", href: "/pm", label: "الصيانة الوقائية", shortLabel: "الوقائية", perms: ["visits.view"] },
    { key: "executions", href: "/executions", label: "التنفيذ", shortLabel: "التنفيذ", perms: ["quotes.view"] },
    { key: "tickets", href: "/tickets", label: "البلاغات", shortLabel: "البلاغات", perms: ["tickets.view"] },
    { key: "dispatch", href: "/tickets/dispatch", label: "توزيع البلاغات", shortLabel: "التوزيع", perms: ["tickets.view"] },
    { key: "inventory", href: "/inventory", label: "قطع الغيار", shortLabel: "القطع", perms: ["inventory.view"] },
    { key: "inspections", href: "/inspections", label: "معاينات المواقع", shortLabel: "المعاينات", perms: ["inspections.view"] },
    { key: "tasks", href: "/tasks", label: "المهام", shortLabel: "المهام", perms: ["tasks.view"] },
    { key: "civil-defense", href: "/civil-defense", label: "المساندة", shortLabel: "المساندة", perms: ["contracts.view"] },
    // رابط الشاشة برمزها السري (يديره المدير): يُفتح في لسان جديد. بلا رمز بعد: صفحة الإدارة حيث يُنشأ
    { key: "tv", href: "/admin", label: "شاشة التلفاز", shortLabel: "الشاشة", perms: ["users.manage"], newTab: true },
  ] },
  { key: "library", label: "المكتبة", items: [
    { key: "catalog", href: "/catalog", label: "بنود التسعير", shortLabel: "البنود", perms: LIBRARY_VIEW },
    { key: "installations", href: "/catalog/installations", label: "التركيبات", shortLabel: "التركيبات", perms: LIBRARY_VIEW },
  ] },
  { key: "people", label: "الفريق", items: [
    { key: "team", href: "/team", label: "فريق العمل", shortLabel: "الفريق", perms: ["team.view"] },
    { key: "external", href: "/external", label: "الجهات الخارجية", shortLabel: "الخارجية", perms: ["team.view"] },
    // للموظف نفسه: راتبه ومستحقاته؛ وللمشرف: إضافي موظفي فريقه (بالوقت فقط)
    { key: "team-overtime", href: "/my/overtime", label: "إضافي الفريق", shortLabel: "الإضافي", perms: ["payroll.overtime"] },
    { key: "my-salary", href: "/my/salary", label: "راتبي", shortLabel: "راتبي", perms: ["payroll.self"] },
  ] },
];
export const HOME: NavEntry = { key: "dashboard", href: "/dashboard", label: "ملخص الأعمال", shortLabel: "الرئيسية", perms: ["dashboard.view"] };
const strip = (n: NavEntry): NavigationItem => ({ key: n.key, href: n.href, label: n.label, shortLabel: n.shortLabel, newTab: n.newTab });

/** Shared RTL shell. Creation/edit pages pass their document's parent section. */
export async function AppShell({ active, children, bare = false }: { active?: ActiveSection; children: ReactNode; bare?: boolean }) {
  const me = await currentUserForPage();
  // الهيكل يُعرض أيضاً في شاشات التحميل (loading.tsx) قبل pageGuard: كلمة مرور مؤقتة => لا قوائم ولا تنبيهات ولا رابط شاشة
  if (me?.mustChangePassword) redirect("/change-password");
  const EMPTY: NoticeSummary = { total: 0, pendingTasks: 0, unread: [], groups: [] };
  const summary = me ? await noticeSummary(me, todayRiyadh()).catch(() => EMPTY) : EMPTY;
  const canAdmin = canAny(me, ["users.manage"]);
  const tv = canAdmin ? await tvToken().catch(() => null) : null;
  const brand = await companyBrand();
  // تنبيه المدير حتى تكتمل «بيانات المنشأة» (التثبيت الجديد، أو بيانات البنك بعد ترحيل 061)
  const setup = me?.isAdmin ? await companyStatus().catch(() => null) : null;
  // منشأة سُجّلت ذاتياً ولم يُوثَّق جوال مالكها بعد (يظهر فقط حين تتوفر قناة إرسال، lib/recovery.ts)
  const verify = me?.isAdmin ? await needsPhoneVerification().catch(() => false) : false;
  const groups: NavigationGroup[] = GROUPS
    .map((g) => ({ key: g.key, label: g.label, items: g.items.filter((n) => canAny(me, n.perms))
      .map((n) => strip(n.key === "tv" && tv ? { ...n, href: `/tv/board?k=${tv}` } : n.key === "tv" ? { ...n, newTab: false } : n)) }))
    .filter((g) => g.items.length > 0);
  const flat = groups.flatMap((g) => g.items);
  const mobileNav = canAny(me, HOME.perms) ? [strip(HOME), ...flat] : flat;
  const home = canAny(me, HOME.perms) ? HOME.href : flat[0]?.href ?? "/account";
  const focusClass = "press-feedback focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-indigo)]";
  return (
    <NavigationSectionProvider key={active} active={active}>
    <div data-app-shell dir="rtl" style={{ "--app-bottom-nav-height": mobileNav.length ? "calc(4.5rem + env(safe-area-inset-bottom))" : "0px" } as CSSProperties}
      className="flex min-h-dvh flex-col bg-background pt-[calc(3.5rem+env(safe-area-inset-top))] text-foreground [--app-nav-clearance:max(var(--app-bottom-nav-height),env(safe-area-inset-bottom))] md:[--app-nav-clearance:env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]">
      <header className="fixed inset-x-0 top-0 z-50 h-[calc(3.5rem+env(safe-area-inset-top))] border-b border-slate-200 bg-white/95 pt-[env(safe-area-inset-top)] backdrop-blur">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
          {/* الشعار الكامل (الرمز والاسم) أفقياً، محاذى لبداية السطر (يمين) بلا قص ولا مط */}
          <Link href={home} aria-label={`الرئيسية — ${brand.name}`} className={`${focusClass} flex h-11 max-w-40 shrink-0 items-center rounded-md`}>
            {/* شعار المنشأة إن ضُبط، وإلا اسمها نصاً (التثبيت الجديد بلا شعار) */}
            {brand.logoUrl
              ? <Image src={brand.logoUrl} alt="" width={1358} height={576} priority unoptimized className="h-8 w-28 object-contain object-right" />
              : <span className="truncate text-sm font-bold text-primary">{brand.name}</span>}
          </Link>
          <DesktopTopNavigation groups={groups} active={active} />
          {/* الطرف الأيسر: أيقونات فقط — الإشعارات، ثم الإعدادات (الإدارة) لمن يديرها، ثم الحساب */}
          {me && (
            <div className="flex shrink-0 items-center gap-0.5">
              <NotificationsPopover summary={summary} active={active === "notifications"} focusClass={focusClass} />
              <div className="hidden items-center gap-0.5 md:flex">
                {canAdmin && (
                  <Link href="/admin" aria-label="الإعدادات والإدارة" title="الإعدادات والإدارة" aria-current={active === "admin" ? "page" : undefined}
                    className={`${focusClass} inline-flex size-11 items-center justify-center rounded-full transition-colors ${active === "admin" ? "bg-[#F0F9FF] text-[#0284C7]" : "text-slate-500 hover:bg-slate-100 hover:text-slate-900"}`}>
                    <Settings aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
                  </Link>
                )}
                <DesktopAccountMenu active={active === "account"} name={me.displayName} />
              </div>
            </div>
          )}
        </div>
      </header>
      <div className="mx-auto flex w-full max-w-screen-2xl flex-1 items-stretch">
        <AppNavigation items={mobileNav} active={active} admin={canAdmin} />
        {/* The measured bar includes its bottom inset; never add that inset again.
            With no mobile bar, clearance falls back to the bottom safe area.
            Column layout: content grows, so the footer sits at the bottom even on short pages. */}
        <main className="flex min-w-0 flex-1 flex-col pb-[var(--app-nav-clearance)]">
          {/* دخول ناعم للمحتوى عند التنقل؛ الشريطان الثابتان خارجه */}
          {setup && (setup.identity.length > 0 || setup.bank.length > 0) && (
            <div role="status" className="border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-950 md:px-6">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{setup.identity.length > 0 ? "أكمل بيانات المنشأة قبل اعتماد العقود والعروض وإصدار الخطابات الرسمية." : "أضف بيانات البنك لإصدار خطابات المطالبة المالية."}</span>
                <span className="text-amber-900/80">الناقص: {gapsText([...setup.identity, ...setup.bank])}</span>
                <Link href="/admin#company" className="font-semibold text-primary underline-offset-4 hover:underline">بيانات المنشأة</Link>
              </div>
            </div>
          )}
          {verify && (
            <div role="status" className="border-b border-sky-200 bg-sky-50 px-4 py-2.5 text-sm text-sky-950 md:px-6">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">وثّق جوال المنشأة لتأمين استعادة الحساب.</span>
                <Link href="/account#verify" className="font-semibold text-primary underline-offset-4 hover:underline">توثيق الجوال</Link>
              </div>
            </div>
          )}
          <PageTransition className={bare ? "flex-1" : "mx-auto w-full max-w-6xl flex-1 p-4 md:p-6"}>{children}</PageTransition>
          <Footer />
        </main>
      </div>
    </div>
    </NavigationSectionProvider>
  );
}
