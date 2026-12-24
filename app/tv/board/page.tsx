import { MonitorX } from "lucide-react";
import { boardData, normalizeTvCode, tvTenant } from "@/lib/tv-board";
import { withTenant } from "@/lib/db";
import { todayRiyadh } from "@/lib/dates";
import { TvBoard } from "@/components/tv-board";
import { companyBrand } from "@/lib/company";
import { lastTvRefresh } from "@/lib/tv-events";

export const dynamic = "force-dynamic";

// شاشة المكتب: /tv/board?k=…  (بلا دخول؛ المفتاح من صفحة الإدارة «نسخ رابط شاشة المكتب»)
export default async function TvBoardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const k = (await searchParams).k;
  const key = normalizeTvCode(typeof k === "string" ? k : "");
  const tenantId = await tvTenant(key);
  if (!tenantId) return (
    <main className="flex h-full flex-col items-center justify-center gap-4 text-center">
      <MonitorX aria-hidden="true" className="size-16 text-white/30" strokeWidth={1.25} />
      <h1 className="text-3xl font-bold">رابط الشاشة غير صالح</h1>
      <p className="text-xl text-white/60">تأكد من الرمز، أو انسخ الرابط من جديد من صفحة الإدارة: «نسخ رابط شاشة المكتب».</p>
    </main>
  );
  return withTenant(tenantId, async () => {
    const brand = await companyBrand();
    return <TvBoard initial={await boardData(todayRiyadh())} k={key} refreshAt={lastTvRefresh(tenantId)} brand={{ name: brand.name, logoUrl: brand.logoUrl }} />;
  });
}
