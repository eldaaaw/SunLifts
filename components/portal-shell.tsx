import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { Building2, ClipboardCheck, Phone, Wallet, Wrench } from "lucide-react";
import { cn } from "cn";
import { phoneDisplay, telNumber } from "@/lib/phone";
import type { PortalMe } from "@/lib/portal-types";
import { PortalSignOut } from "./portal-forms";

type Brand = { name: string; phone: string; logoHeaderUrl: string | null };
export type PortalTab = "home" | "pm" | "breakdowns" | "balances";
const TABS = [["home", "/portal", "المباني", Building2], ["pm", "/portal/pm", "الصيانة", ClipboardCheck], ["breakdowns", "/portal/breakdowns", "الأعطال", Wrench], ["balances", "/portal/balances", "المستحقات", Wallet]] as const;
export const portalCard = "rounded-3xl bg-white shadow-sm ring-1 ring-black/5";

/** إطار صفحات البوابة. منفصل عن AppShell: لا روابط ولا إشعارات للموظفين */
export function PortalShell({ me, brand, active, title, children }: { me: PortalMe; brand: Brand; active: PortalTab; title: string; children: ReactNode }) {
  return (
    <div dir="rtl" className="min-h-svh bg-background pb-[calc(5.5rem+env(safe-area-inset-bottom))] text-foreground sm:pb-12">
      <header className="border-b border-black/5 bg-white pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          {brand.logoHeaderUrl ? <Image src={brand.logoHeaderUrl} alt={brand.name} width={720} height={273} unoptimized className="h-9 w-auto" /> : <p className="truncate font-bold text-primary">{brand.name}</p>}
          <div className="ms-auto min-w-0 text-end"><p className="truncate text-sm font-semibold">{me.name}</p><p className="truncate text-xs text-muted-foreground">{me.clientName}</p></div>
          <PortalSignOut />
        </div>
        <nav aria-label="أقسام البوابة" className="fixed inset-x-0 bottom-0 z-20 border-t border-black/5 bg-white pb-[env(safe-area-inset-bottom)] sm:static sm:border-0 sm:pb-0">
          <ul className="mx-auto flex max-w-3xl sm:gap-1 sm:px-3">
            {TABS.filter(([k]) => k !== "balances" || me.canViewFinance).map(([k, href, label, Icon]) => (
              <li key={k} className="flex-1 sm:flex-none">
                <Link href={href} aria-current={k === active ? "page" : undefined}
                  className={cn("flex min-h-14 flex-col items-center justify-center gap-1 px-3 text-xs font-medium sm:min-h-11 sm:flex-row sm:gap-2 sm:border-b-2 sm:text-sm", k === active ? "text-primary sm:border-primary" : "text-muted-foreground hover:text-foreground sm:border-transparent")}>
                  <Icon aria-hidden="true" className="size-5 sm:size-4" />{label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-6">
        <h1 className="text-2xl font-bold">{title}</h1>
        {children}
        {brand.phone && (
          <p className="pt-4 text-center text-sm text-muted-foreground">
            للتواصل: <a href={`tel:${telNumber(brand.phone)}`} className="inline-flex items-center gap-1 font-semibold text-primary"><Phone aria-hidden="true" className="size-4" /><bdi dir="ltr">{phoneDisplay(brand.phone)}</bdi></a>
          </p>
        )}
      </main>
    </div>
  );
}
export function PortalEmpty({ children }: { children: ReactNode }) {
  return <p className={cn(portalCard, "px-5 py-10 text-center text-sm leading-6 text-muted-foreground")}>{children}</p>;
}
/** إطار صفحتي الدخول والدعوة */
export function PortalGate({ brand, title, text, children }: { brand: Brand; title: string; text: ReactNode; children?: ReactNode }) {
  return (
    <main dir="rtl" className="flex min-h-svh items-center justify-center bg-background px-6 py-12 text-foreground">
      <section aria-labelledby="gate-h" className="w-full max-w-[360px]">
        {brand.logoHeaderUrl ? <Image src={brand.logoHeaderUrl} alt={brand.name} width={720} height={273} unoptimized className="mx-auto mb-10 h-auto w-32" /> : <p className="mb-10 text-center text-lg font-bold text-primary">{brand.name}</p>}
        <h1 id="gate-h" className="text-center text-[30px] leading-tight font-semibold">{title}</h1>
        <p className="mt-3 mb-8 text-center text-[15px] leading-relaxed text-muted-foreground">{text}</p>
        {children}
      </section>
    </main>
  );
}
