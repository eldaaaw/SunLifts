import Link from "next/link";
import { ArrowUpDown, CalendarClock, ChevronLeft, Image as ImageIcon, MapPin, UserRound } from "lucide-react";
import { INSPECTION_LABEL, type InspectionRow, type InspectionStatus } from "@/lib/inspection-types";
import { money } from "@/lib/totals";

// حالات بألوان دلالية هادئة: مجدولة أزرق، مكتملة (بانتظار القرار) كهرماني، مقبولة أخضر، مرفوضة أحمر
export const STATUS_PILL: Record<InspectionStatus, string> = {
  scheduled: "bg-blue-50 text-blue-700",
  done: "bg-amber-100 text-amber-800",
  accepted: "bg-green-100 text-green-700",
  rejected: "bg-red-100 text-red-700",
};
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

/** «15 أكتوبر 2026، 16:45» من الموعد المحلي (YYYY-MM-DDTHH:mm بتوقيت الرياض) */
export function inspectionDate(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(local);
  if (!m) return "";
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}${m[4] ? `، ${m[4]}` : ""}`;
}

/**
 * قائمة المعاينات. الشاشة الواسعة: صفوف بأعمدة داخل مجموعة واحدة. الجوال: بطاقة مستقلة لكل معاينة
 * (الرقم والحالة، ثم العميل والموقع، ثم فاصل والموعد والمعاين مقابل المصاعد والصور). البطاقة كلها رابط.
 */
export function InspectionsList({ rows, showAgents }: { rows: InspectionRow[]; showAgents: boolean }) {
  return (
    <ul className="space-y-3 md:space-y-0 md:divide-y md:divide-border/40 md:overflow-hidden md:rounded-3xl md:bg-white md:shadow-sm md:ring-1 md:ring-black/5">
      {rows.map((r) => {
        const date = r.scheduledAt ? inspectionDate(r.scheduledAt) : "";
        return (
          <li key={r.id} className="relative cursor-pointer rounded-2xl border border-border/60 bg-card p-4 shadow-sm transition-colors hover:bg-muted/50 has-[a:focus-visible]:bg-muted/50 md:grid md:grid-cols-[minmax(0,1fr)_13rem_8.5rem_8rem_1rem] md:items-center md:gap-5 md:rounded-none md:border-0 md:bg-transparent md:px-5 md:py-4 md:shadow-none">
            {/* الجوال: بطاقة بتسلسل واضح */}
            <div className="md:hidden">
              <p className="flex items-center justify-between gap-2">
                <bdi dir="ltr" className="text-xs tabular-nums text-muted-foreground">{r.serial}</bdi>
                <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_PILL[r.status]}`}>{INSPECTION_LABEL[r.status]}</span>
              </p>
              <Link href={`/inspections/${r.id}`} className="mt-1.5 block truncate text-lg font-bold leading-snug text-primary outline-none after:absolute after:inset-0 after:rounded-2xl after:content-['']">
                {r.clientName || "عميل غير مسمّى"}
              </Link>
              {r.projectLocation && <p className="mt-0.5 flex min-w-0 items-center gap-1 text-sm text-muted-foreground"><MapPin aria-hidden="true" className="size-3.5 shrink-0" /><span className="truncate">{r.projectLocation}</span></p>}
              <div className="mt-3 flex items-center justify-between gap-3 border-t border-border/40 pt-3 text-xs text-muted-foreground [&_span]:inline-flex [&_span]:items-center [&_span]:gap-1 [&_span]:whitespace-nowrap">
                <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <span><CalendarClock aria-hidden="true" className="size-3.5" />{date || "بلا موعد"}</span>
                  {r.inspector && <span><UserRound aria-hidden="true" className="size-3.5" />{r.inspector}</span>}
                </p>
                <p className="flex shrink-0 items-center gap-3 tabular-nums">
                  <span title="عدد المصاعد"><ArrowUpDown aria-hidden="true" className="size-3.5" />{r.elevatorsCount ?? "—"}<em className="sr-only not-italic"> مصاعد</em></span>
                  <span title="عدد الصور"><ImageIcon aria-hidden="true" className="size-3.5" />{r.photoCount}<em className="sr-only not-italic"> صور</em></span>
                </p>
              </div>
            </div>
            {/* الشاشة الواسعة: العميل والموقع أولاً، والرابط يغطي الصف كله (مخفي على الجوال فلا يتكرر في التنقل بلوحة المفاتيح) */}
            <div className="hidden min-w-0 md:block md:flex-1">
              <Link href={`/inspections/${r.id}`} className="block truncate text-lg font-semibold leading-snug outline-none after:absolute after:inset-0 after:content-['']">
                {r.clientName || "عميل غير مسمّى"}
              </Link>
              <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                <bdi dir="ltr" className="shrink-0 tabular-nums">{r.serial}</bdi>
                {r.projectLocation && <><span aria-hidden="true">·</span><MapPin aria-hidden="true" className="size-3.5 shrink-0" /><span className="truncate">{r.projectLocation}</span></>}
              </p>
            </div>

            {/* المعاين والموعد */}
            <div className="hidden min-w-0 space-y-1 text-sm md:block">
              <p className="flex items-center gap-1.5 truncate"><UserRound aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" /><span className="truncate">{r.inspector || <span className="text-muted-foreground">بلا معاين</span>}</span></p>
              <p className="flex items-center gap-1.5 text-muted-foreground"><CalendarClock aria-hidden="true" className="size-3.5 shrink-0" />{date || "بلا موعد"}</p>
              {showAgents && r.agentName && <p className="truncate text-xs text-muted-foreground">المندوب: {r.agentName}</p>}
            </div>

            {/* الأرقام: المصاعد والصور، والقيمة المتوقعة إن وُجدت */}
            <div className="hidden text-sm md:block">
              <p className="flex items-center gap-3 tabular-nums">
                <span className="inline-flex items-center gap-1" title="عدد المصاعد"><ArrowUpDown aria-hidden="true" className="size-3.5 text-muted-foreground" />{r.elevatorsCount ?? "—"}<span className="sr-only"> مصاعد</span></span>
                <span className="inline-flex items-center gap-1" title="عدد الصور"><ImageIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />{r.photoCount}<span className="sr-only"> صور</span></span>
              </p>
              {r.expectedTotal > 0 && <p className="mt-1 text-xs text-muted-foreground" title="القيمة المتوقعة"><bdi dir="ltr" className="tabular-nums">{money(r.expectedTotal)}</bdi> ⃁</p>}
            </div>

            {/* الحالة */}
            <div className="hidden shrink-0 md:block md:min-w-0">
              <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${STATUS_PILL[r.status]}`}>{INSPECTION_LABEL[r.status]}</span>
              {r.status === "rejected" && r.rejectReason && <p className="mt-1 hidden truncate text-xs text-muted-foreground md:block" title={r.rejectReason}>{r.rejectReason}</p>}
            </div>
            <ChevronLeft aria-hidden="true" className="hidden size-4 shrink-0 text-muted-foreground/60 md:block" />
          </li>
        );
      })}
    </ul>
  );
}
