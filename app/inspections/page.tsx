import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, ClipboardList, ClipboardCheck, Plus, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { InspectionToolbar } from "@/components/inspection-toolbar";
import { InspectionsList } from "@/components/inspections-list";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listAgents } from "@/lib/agents";
import { INSPECTIONS_PAGE_SIZE, INSPECTION_LABEL, INSPECTION_STATUSES, INSPECTION_VIEW_LABEL, isInspectionView, listInspections } from "@/lib/inspections";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "معاينات المواقع" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const pill = "press-feedback inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold";
// على الجوال: صف صغير يتمرر أفقياً تحت الرأس بدل أزرار الرأس الكبيرة
const chip = "press-feedback inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-secondary/60 px-3.5 text-xs font-semibold text-foreground";

export default async function InspectionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const me = await pageGuard("inspections.view");
  const sp = await searchParams;
  const q = one(sp.q), status = one(sp.status), agent = one(sp.agent), viewRaw = one(sp.view), page = Math.max(1, Number(one(sp.page)) || 1);
  const view = isInspectionView(viewRaw) ? viewRaw : "";
  const showAgents = can(me, "agents.view");
  const [{ rows, total, counts }, agents] = await Promise.all([listInspections({ q, status, agent: showAgents ? agent : "", page, view }), showAgents ? listAgents(true) : Promise.resolve([])]);
  const pages = Math.max(1, Math.ceil(total / INSPECTIONS_PAGE_SIZE));
  const filtered = Boolean(q || status || agent || view);
  // روابط تحافظ على البحث والمرشحات الأخرى، وتعود للصفحة الأولى عند تغيير الحالة
  const link = (over: { status?: string; page?: number; view?: string | null }) => {
    const u = new URLSearchParams();
    if (q) u.set("q", q);
    const st = over.status ?? status; if (st) u.set("status", st);
    if (agent) u.set("agent", agent);
    const v = over.view === null ? "" : over.view ?? view; if (v) u.set("view", v);
    if (over.page && over.page > 1) u.set("page", String(over.page));
    const s = u.toString();
    return `/inspections${s ? `?${s}` : ""}`;
  };
  const allCount = INSPECTION_STATUSES.reduce((t, s) => t + counts[s], 0);
  const segments = [{ key: "", label: "الكل", n: allCount }, ...INSPECTION_STATUSES.map((s) => ({ key: s, label: INSPECTION_LABEL[s], n: counts[s] }))];

  return (
    <AppShell active="inspections">
      <div className="space-y-4 md:space-y-5">
        <header className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="type-large-title">معاينات المواقع</h1>
            <p className="mt-1 hidden text-sm text-muted-foreground md:block">سجّل المعاينة وصورها، ثم حوّلها إلى عقد أو عرض سعر بضغطة.</p>
          </div>
          <div className="hidden flex-wrap items-center gap-2 md:flex">
            <Link href="/inspections/calendar" className={`${pill} bg-white text-foreground shadow-sm ring-1 ring-black/5 hover:bg-secondary`}><CalendarDays aria-hidden="true" className="size-4" />العرض الأسبوعي</Link>
            {can(me, "catalog.manage") && <Link href="/inspections/template" className={`${pill} bg-white text-foreground shadow-sm ring-1 ring-black/5 hover:bg-secondary`}><ClipboardList aria-hidden="true" className="size-4" />قائمة الفحص</Link>}
          </div>
          {/* الجوال: الإجراء الأساسي زر دائري بعلامة + في طرف الرأس */}
          {can(me, "inspections.edit") && (
            <Button asChild size="action" className="size-11 shrink-0 px-0 md:hidden">
              <Link href="/inspections/new" aria-label="معاينة جديدة"><Plus className="size-5" /></Link>
            </Button>
          )}
        </header>

        {/* الجوال: العرض الأسبوعي وقائمة الفحص صف صغير يتمرر أفقياً */}
        <nav aria-label="عروض المعاينات" className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:hidden">
          <Link href="/inspections/calendar" className={chip}><CalendarDays aria-hidden="true" className="size-3.5" />العرض الأسبوعي</Link>
          {can(me, "catalog.manage") && <Link href="/inspections/template" className={chip}><ClipboardList aria-hidden="true" className="size-3.5" />قائمة الفحص</Link>}
        </nav>

        {/* مرشّح المندوب لمن يملك صلاحية المناديب فقط (لا يظهر للمعاين أو الفني) */}
        <InspectionToolbar agents={showAgents ? agents.map((a) => ({ id: a.id, name: a.name })) : undefined}
          action={can(me, "inspections.edit") && (
            <Button asChild size="action" className="max-md:hidden"><Link href="/inspections/new"><Plus data-icon="inline-start" />معاينة جديدة</Link></Button>
          )} />

        {/* مفتاح مقسّم للحالة بأسلوب iOS: شريط رمادي خفيف والحالة المختارة حبّة بيضاء، يتمرر أفقياً على الجوال */}
        <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
          <nav aria-label="تصفية بالحالة" className="inline-flex gap-0.5 rounded-xl bg-secondary/50 p-1">
            {segments.map((sg) => {
              const active = status === sg.key;
              return (
                <Link key={sg.key || "all"} href={link({ status: sg.key, page: 1 })} aria-current={active ? "page" : undefined}
                  className={`flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-sm transition-colors ${active ? "bg-white font-semibold text-foreground shadow-sm" : "font-medium text-muted-foreground hover:text-foreground"}`}>
                  {sg.label}<span className={`text-xs tabular-nums ${active ? "text-muted-foreground" : "text-muted-foreground/70"}`}>{sg.n}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {view && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            القائمة تعرض:
            <Link href={link({ view: null })} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-primary/10 ps-3 pe-2 font-medium text-primary hover:bg-primary/15">
              {INSPECTION_VIEW_LABEL[view]}<X aria-hidden="true" className="size-3.5" /><span className="sr-only">إزالة</span>
            </Link>
          </p>
        )}

        {rows.length === 0 ? (
          <div className="flex flex-col items-center rounded-3xl bg-white px-4 py-12 text-center shadow-sm ring-1 ring-black/5">
            <ClipboardCheck aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
            <p className="mt-3 font-semibold">{filtered ? "لا نتائج مطابقة" : "لا توجد معاينات بعد"}</p>
            <p className="mt-1 text-sm text-muted-foreground">{filtered ? "جرّب كلمة أقصر أو حالة أخرى." : "ستظهر المعاينات هنا بعد تسجيلها."}</p>
            {can(me, "inspections.edit") && !filtered && <Link href="/inspections/new" className={`${pill} mt-4 bg-primary text-white hover:bg-[var(--primary-hover)]`}><Plus aria-hidden="true" className="size-4" />أنشئ أول معاينة</Link>}
          </div>
        ) : (
          <>
            <InspectionsList rows={rows} showAgents={showAgents} />
            {pages > 1 && (
              <nav aria-label="الصفحات" className="flex items-center justify-between gap-3 text-sm">
                {page > 1 ? <Link className={`${pill} bg-white shadow-sm ring-1 ring-black/5 hover:bg-secondary`} href={link({ page: page - 1 })}>السابق</Link> : <span />}
                <span className="text-muted-foreground">صفحة {page} من {pages}</span>
                {page < pages ? <Link className={`${pill} bg-white shadow-sm ring-1 ring-black/5 hover:bg-secondary`} href={link({ page: page + 1 })}>التالي</Link> : <span />}
              </nav>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
