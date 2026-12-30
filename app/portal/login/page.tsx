import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PortalLoginForm } from "@/components/portal-forms";
import { PortalGate } from "@/components/portal-shell";
import { COMPANY_COOKIE, normalizeCompanyCode } from "@/lib/company-code";
import { TenantSuspendedError } from "@/lib/db";
import { currentPortalUser, portalBrand } from "@/lib/portal-auth";
import { soleTenantId } from "@/lib/tenants";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "دخول بوابة العملاء" };

export default async function PortalLogin({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  // منشأة موقوفة: رسالة هنا بلا تحويل (portalPage يحوّل إلى هنا)
  const me = await currentPortalUser().catch((e) => { if (e instanceof TenantSuspendedError) return "suspended" as const; throw e; });
  if (me && me !== "suspended") redirect("/portal");
  const suspended = me === "suspended";
  const c = (await searchParams).c, code = normalizeCompanyCode(typeof c === "string" ? c : null) ?? normalizeCompanyCode((await cookies()).get(COMPANY_COOKIE)?.value) ?? "";
  return (
    <PortalGate brand={await portalBrand()} title="بوابة العملاء" text={suspended ? "البوابة غير متاحة حالياً. تواصل مع شركة الصيانة." : "ادخل برقم جوالك لمتابعة مصاعد مبانيك."}>
      <PortalLoginForm companyCode={code} askCompany={!(await soleTenantId())} />
      <p className="mt-6 text-center text-sm leading-6 text-muted-foreground">نسيت كلمة المرور؟ اطلب رابطاً جديداً من شركة الصيانة.</p>
    </PortalGate>
  );
}
