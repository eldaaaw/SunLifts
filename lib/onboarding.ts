import { db } from "./db";
import { companyStatus } from "./company";
import { brandStatus } from "./brand-assets";
import { gapsText } from "./company-identity";

/**
 * أول تشغيل للمنشأة (Phase 4B.4): قائمة خطوات تُحسب من البيانات القائمة نفسها (لا جدول جديد)، فتكتمل الخطوة حين يكتمل ما تمثله:
 *  بيانات المنشأة (identityGaps)، البنك (bankGaps)، الشعار (brandStatus)، موظف واحد على الأقل غير المالك، ومشاركة رابط الدخول.
 * المحفوظ فقط في app_settings «onboarding»: هل نُسخ رابط الدخول، وهل أُخفيت البطاقة من الرئيسية.
 */
export type StepKey = "company" | "bank" | "logo" | "staff" | "link";
export type OnboardingStep = { key: StepKey; title: string; detail: string; href: string; done: boolean };
export type OnboardingFacts = { identityGaps: string[]; bankGaps: string[]; hasLogo: boolean; users: number; linkShared: boolean };
export type Onboarding = { steps: OnboardingStep[]; done: number; total: number; complete: boolean; dismissed: boolean; companyCode: string | null };

/** الخطوات من الحقائق (دالة صرفة، تُختبر وحدها) */
export function onboardingSteps(f: OnboardingFacts): OnboardingStep[] {
  return [
    { key: "company", href: "/admin#company", done: f.identityGaps.length === 0, title: "بيانات المنشأة",
      detail: f.identityGaps.length ? `الاسم والأرقام النظامية كما تُطبع في العقود والعروض. الناقص: ${gapsText(f.identityGaps)}` : "مكتملة" },
    { key: "bank", href: "/admin#company", done: f.bankGaps.length === 0, title: "الحساب البنكي",
      detail: f.bankGaps.length ? `لخطابات المطالبة المالية. الناقص: ${gapsText(f.bankGaps)}` : "مكتمل" },
    { key: "logo", href: "/admin#brand", done: f.hasLogo, title: "شعار المنشأة",
      detail: f.hasLogo ? "مرفوع" : "يظهر في شريط التطبيق وصفحة الدخول والوثائق" },
    { key: "staff", href: "/admin#users", done: f.users > 1, title: "أضف موظفيك",
      detail: f.users > 1 ? `${f.users - 1} موظف` : "حساب لكل موظف بدوره وصلاحياته، ويدخل باسمه أو بجواله" },
    { key: "link", href: "/onboarding#link", done: f.linkShared, title: "شارك رابط الدخول",
      detail: f.linkShared ? "نُسخ الرابط" : "رابط فيه رمز المنشأة، فلا يحتاج موظفوك لكتابته" },
  ];
}

type Saved = { linkShared?: boolean; dismissed?: boolean };
async function saved(): Promise<Saved> {
  return ((await db.query(`select value from app_settings where key = 'onboarding'`)).rows[0]?.value as Saved | undefined) ?? {};
}
async function save(patch: Saved) {
  await db.query(`insert into app_settings (key, value) values ('onboarding', $1::jsonb)
                  on conflict (tenant_id, key) do update set value = app_settings.value || excluded.value`, [JSON.stringify(patch)]);
}

/** حالة أول تشغيل للمنشأة الحالية */
export async function loadOnboarding(): Promise<Onboarding> {
  const [status, brand, users, s, code] = await Promise.all([
    companyStatus(), brandStatus(),
    db.query(`select count(*)::int as n from users where active`).then((r) => r.rows[0].n as number),
    saved(),
    db.query(`select slug from tenants where id = current_tenant_id()`).then((r) => (r.rows[0]?.slug as string | undefined) ?? null),
  ]);
  const hasLogo = brand.some((b) => (b.slot === "logo" || b.slot === "logo_header") && b.source === "uploaded");
  const steps = onboardingSteps({ identityGaps: status.identity, bankGaps: status.bank, hasLogo, users, linkShared: !!s.linkShared });
  const done = steps.filter((x) => x.done).length;
  return { steps, done, total: steps.length, complete: done === steps.length, dismissed: !!s.dismissed, companyCode: code };
}

export const dismissOnboarding = (dismissed: boolean) => save({ dismissed });
export const markLoginLinkShared = () => save({ linkShared: true });
