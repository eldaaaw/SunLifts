"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BadgeDollarSign, Boxes, CalendarCheck, CalendarDays, ChevronDown, ClipboardCheck, Clock, Contact, FileSpreadsheet, FileText, HandCoins, Handshake, HardHat, Hourglass, Landmark, Layers, LayoutDashboard, Library, ListChecks, MonitorPlay, MoreHorizontal, ReceiptText, Settings, Shield, Siren, Users, Wallet, WalletCards, Wrench } from "lucide-react";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { AccountActions } from "./account-actions";

const icons = { dashboard: LayoutDashboard, inspections: ClipboardCheck, contracts: FileText, visits: CalendarDays, pm: CalendarCheck, tickets: Wrench, dispatch: Siren, inventory: Boxes, executions: HardHat, tasks: ListChecks, quotes: ReceiptText, agents: WalletCards, finance: Landmark, aging: Hourglass, "tax-invoices": FileSpreadsheet, payroll: BadgeDollarSign, accounts: HandCoins, clients: Users, catalog: Library, installations: Layers, "civil-defense": Shield, team: Contact, external: Handshake, "my-salary": Wallet, "team-overtime": Clock, tv: MonitorPlay, admin: Settings };
export type NavigationKey = keyof typeof icons;
/** newTab: يُفتح في لسان جديد (شاشة التلفاز تعمل وحدها بلا جلسة) */
export type NavigationItem = { key: NavigationKey; href: string; label: string; shortLabel: string; newTab?: boolean };
export type NavigationGroup = { key: string; label: string; items: NavigationItem[] };
export type ActiveSection = NavigationKey | "notifications" | "account";
// شريط الجوال: خمسة تبويبات ثم «المزيد» (عرف iOS). ما عداها (العقود والمساندة والعروض…) والحساب في ورقة «المزيد»
const primaryKeys: NavigationKey[] = ["dashboard", "tasks", "visits", "tickets", "inspections"];
const tabClass = "press-feedback flex h-full min-h-[44px] w-full min-w-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary/40";
const selectedClass = "bg-[var(--brand-soft)] text-[var(--brand-indigo)] ring-1 ring-inset ring-[var(--brand)]";
const idleClass = "text-[var(--brand-muted)] hover:bg-[var(--brand-soft)]";
const focusClass = "press-feedback focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand-indigo)]";

const SectionContext = createContext<{ active?: ActiveSection; setActive: (section: ActiveSection) => void } | null>(null);

export function NavigationSectionProvider({ active: initialActive, children }: { active?: ActiveSection; children: ReactNode }) {
  const pathname = usePathname();
  const [override, setOverride] = useState<{ pathname: string; section: ActiveSection } | null>(null);
  const routeSection = pathname.split("/")[1];
  const inferredSection = routeSection in icons || routeSection === "account" || routeSection === "notifications" ? routeSection as ActiveSection : undefined;
  // Builder type switches belong to this route, never to the next screen.
  const active = override?.pathname === pathname ? override.section : initialActive ?? inferredSection;
  const setActive = (section: ActiveSection) => setOverride({ pathname, section });
  return <SectionContext.Provider value={{ active, setActive }}>{children}</SectionContext.Provider>;
}

export function useNavigationSection() { return useContext(SectionContext); }

const newTabProps = (item: NavigationItem) => (item.newTab ? { target: "_blank", rel: "noopener" } : {});

/**
 * الشريط العلوي (من md): مجموعات منسدلة بجوار الشعار. المجموعة التي فيها القسم الحالي تُعلَّم، وفي قائمتها يُعلَّم القسم نفسه.
 * عناصر القائمة روابط حقيقية (تُفتح في لسان جديد بالضغط الأوسط، وتعمل بالأسهم وEnter من لوحة المفاتيح).
 */
export function DesktopTopNavigation({ groups, active: parentActive }: { groups: NavigationGroup[]; active?: ActiveSection }) {
  const section = useNavigationSection();
  const active = section?.active ?? parentActive;
  return (
    <nav aria-label="التنقل الرئيسي" className="hidden min-w-0 flex-1 items-center gap-1 md:flex">
      {groups.map((g) => {
        const current = g.items.some((i) => i.key === active);
        return (
          <DropdownMenu key={g.key} modal={false}>
            <DropdownMenuTrigger
              className={`group flex h-9 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full px-3 text-sm outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-primary/40 data-[state=open]:bg-slate-100 ${current ? "bg-[#F0F9FF] font-semibold text-[#0284C7]" : "font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}>
              {g.label}
              <ChevronDown aria-hidden="true" className="size-3.5 opacity-60 transition-transform duration-200 group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={8} className="min-w-60 bg-white/95 backdrop-blur-xl">
              {g.items.map((item) => {
                const Icon = icons[item.key], on = active === item.key;
                return (
                  <DropdownMenuItem key={item.key} asChild className={on ? "bg-[#F0F9FF] font-semibold text-[#0284C7] [&_svg]:text-[#0284C7]" : undefined}>
                    <Link href={item.href} aria-current={on ? "page" : undefined} {...newTabProps(item)}>
                      <Icon aria-hidden="true" strokeWidth={1.75} />
                      <span>{item.label}</span>
                    </Link>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      })}
    </nav>
  );
}

export function AppNavigation({ items, active: parentActive, admin = false }: { items: NavigationItem[]; active?: ActiveSection; admin?: boolean }) {
  const section = useNavigationSection();
  const active = section?.active ?? parentActive;
  const [open, setOpen] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const moreTrigger = useRef<HTMLButtonElement>(null);
  const primary = primaryKeys.flatMap((key) => items.filter((item) => item.key === key));
  const secondary = items.filter((item) => !primaryKeys.includes(item.key));
  // «المزيد» يُعلَّم حين تكون في قسم من أقسامه أو في الحساب والإدارة
  const moreActive = secondary.some((item) => item.key === active) || active === "account" || active === "admin";

  useEffect(() => {
    const element = bar.current;
    const shell = element?.closest<HTMLElement>("[data-app-shell]");
    if (!element || !shell) return;
    // Full border-box height = controls + padding + bottom safe area.
    // Consumers must not add env(safe-area-inset-bottom) to this measurement.
    const resize = new ResizeObserver(() => {
      shell.style.setProperty("--app-bottom-nav-height", `${element.getBoundingClientRect().height}px`);
    });
    resize.observe(element);
    const wide = window.matchMedia("(min-width: 48rem)");
    const onResize = () => { if (wide.matches) setOpen(false); };
    wide.addEventListener("change", onResize);
    return () => { resize.disconnect(); wide.removeEventListener("change", onResize); shell.style.removeProperty("--app-bottom-nav-height"); };
  }, []);

  /** صف في ورقة «المزيد» */
  function destination(item: NavigationItem) {
    const Icon = icons[item.key];
    return (
      <Link key={item.key} href={item.href} aria-current={active === item.key ? "page" : undefined} {...newTabProps(item)}
        onNavigate={() => setOpen(false)}
        className={`${focusClass} flex min-h-[44px] min-w-0 items-center gap-3 rounded-lg px-3 py-3 text-sm font-semibold ${active === item.key ? selectedClass : idleClass}`}>
        <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
        <span>{item.label}</span>
      </Link>
    );
  }

  /** تبويب في الشريط السفلي: أيقونة صغيرة ونص دقيق في سطر واحد، والقسم الحالي بلون الهوية */
  function tab(item: NavigationItem) {
    const Icon = icons[item.key], on = active === item.key;
    return (
      <Link key={item.key} href={item.href} aria-current={on ? "page" : undefined} className={`${tabClass} ${on ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
        <Icon aria-hidden="true" className="size-[22px] shrink-0" strokeWidth={on ? 2.1 : 1.75} />
        <span className="text-[10px] leading-none font-medium whitespace-nowrap">{item.shortLabel}</span>
      </Link>
    );
  }

  return (
    <>
      {items.length > 0 && (
        // شبكة بعدد التبويبات المسموحة لهذا الدور + «المزيد» (ستة للمدير)، فلا تبقى خانة فارغة لمن ينقصه قسم.
        // الارتفاع 68px فوق منطقة مؤشر iOS السفلي (safe-area)
        <nav ref={bar} aria-label="التنقل الرئيسي للهاتف" style={{ gridTemplateColumns: `repeat(${primary.length + 1}, minmax(0, 1fr))` }}
          className="fixed inset-x-0 bottom-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom))] border-t border-border bg-white/90 pb-[env(safe-area-inset-bottom)] pl-[max(0.25rem,env(safe-area-inset-left))] pr-[max(0.25rem,env(safe-area-inset-right))] backdrop-blur-xl md:hidden">
          {primary.map(tab)}
          <Dialog open={open} onOpenChange={setOpen}>
              <DialogTrigger asChild>
                <button ref={moreTrigger} type="button" aria-label={moreActive ? "المزيد، القسم الحالي" : "المزيد"}
                  className={`${tabClass} ${moreActive ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
                  <MoreHorizontal aria-hidden="true" className="size-[22px] shrink-0" strokeWidth={moreActive ? 2.1 : 1.75} />
                  <span className="text-[10px] leading-none font-medium whitespace-nowrap">المزيد</span>
                </button>
              </DialogTrigger>
              <DialogContent dir="rtl" placement="bottom" className="max-w-full rounded-2xl"
                onOpenAutoFocus={(event) => {
                  // التركيز على أول قسم لا على «الخروج»: ضغطة Enter عابرة كانت تُخرج المستخدم
                  event.preventDefault();
                  (event.currentTarget as HTMLElement).querySelector<HTMLElement>("a[href]")?.focus();
                }}
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  // A size-class change hides the trigger; return to visible navigation.
                  if (!window.matchMedia("(min-width: 48rem)").matches) moreTrigger.current?.focus();
                }}>
                <DialogHeader><DialogTitle>المزيد</DialogTitle><DialogDescription>بقية الأقسام والحساب</DialogDescription></DialogHeader>
                <DialogBody className="space-y-4">
                  {secondary.length > 0 && (
                    <nav aria-label="أقسام إضافية" className="space-y-1">
                      {secondary.map((item) => destination(item))}
                    </nav>
                  )}
                  <section aria-labelledby="more-account" className="space-y-1 border-t border-border/60 pt-3">
                    <h3 id="more-account" className="px-3 pb-1 text-xs font-semibold text-muted-foreground">الحساب</h3>
                    <AccountActions close={() => setOpen(false)} admin={admin} />
                  </section>
                </DialogBody>
              </DialogContent>
            </Dialog>
        </nav>
      )}
    </>
  );
}
