import Image from "next/image";
import type { ReactNode } from "react";
import { BadgeCheck, Pencil, type LucideIcon } from "lucide-react";
import { cn } from "cn";

/**
 * بطاقة ملف الموظف (بطاقة جهة اتصال بأسلوب iOS): صورة كبيرة في الأعلى، ثم الاسم وشارة التحقق والنبذة،
 * ثم سطر الأرقام وزر الإجراء. كل البيانات من الخصائص؛ بلا صورة تظهر الحروف الأولى على تدرّج هادئ
 * (لا صورة بديلة لشخص آخر).
 */
export type ProfileStat = { icon: LucideIcon; value: number | string; label: string };
/** شريحة معلومات العمل («المهنة: …»، «الفريق: …»). muted: قيمة غائبة («لم يُضَف لفريق») بلون أخفت */
export type ProfileChip = { icon: LucideIcon; label: string; value: string; muted?: boolean };

export function EmployeeProfileCard({ name, bio, photoUrl, initial, tone = "from-sky-100 to-sky-200 text-sky-700", verified, verifiedLabel = "ملف مكتمل", status, chips = [], stats = [], action, onEdit, className }: {
  name: string; bio?: string; photoUrl?: string | null; initial: string; tone?: string;
  verified?: boolean; verifiedLabel?: string; status?: ReactNode; chips?: ProfileChip[]; stats?: ProfileStat[]; action?: ReactNode;
  /** زر «تعديل» زجاجي في زاوية الصورة (لمن يدير المستخدمين) */
  onEdit?: () => void; className?: string;
}) {
  return (
    // ممدودة كبطاقة جهة اتصال: صورة 3:4 ومسافة سفلية أوسع وحد أدنى للارتفاع
    <article className={cn("mx-auto flex min-h-[420px] w-full max-w-sm flex-col rounded-[2rem] border border-border/50 bg-white p-3 pb-5 shadow-sm", className)}>
      <div className="relative mb-4 aspect-[3/4] w-full shrink-0 overflow-hidden rounded-[1.5rem] bg-muted">
        {photoUrl
          ? <Image src={photoUrl} alt={name} fill sizes="(max-width: 640px) 100vw, 384px" className="object-cover" />
          : <span aria-hidden="true" className={cn("flex size-full items-center justify-center bg-linear-to-b text-[7rem] font-bold", tone)}>{initial}</span>}
        {status && <div className="absolute start-3 top-3">{status}</div>}
        {/* الحالة في بداية السطر (يمين) والتعديل في الزاوية المقابلة (يسار)، فلا يتزاحمان */}
        {onEdit && (
          <button type="button" onClick={onEdit} aria-label={`تعديل بيانات ${name}`}
            className="absolute top-4 left-4 z-10 flex size-9 cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/40 shadow-sm backdrop-blur-md transition-all hover:scale-105 hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary motion-reduce:hover:scale-100 dark:bg-black/40">
            <Pencil aria-hidden="true" className="size-4 text-foreground/90" />
          </button>
        )}
      </div>

      <div className="px-2">
        <h2 className="flex items-center gap-1.5 text-2xl font-bold text-primary">
          <span className="truncate">{name}</span>
          {verified && <BadgeCheck className="size-5 shrink-0 text-green-500" aria-label={verifiedLabel} role="img" />}
        </h2>
        {bio && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{bio}</p>}

        {/* معلومات العمل بين النبذة وسطر الأرقام: حبّات بلون نغمي هادئ بلا إطار */}
        {chips.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-2">
            {chips.map((c) => (
              <li key={c.label} className={cn("flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-secondary/50 px-3 py-1.5 text-xs font-medium text-secondary-foreground", c.muted && "text-muted-foreground")}>
                <c.icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{c.label}: {c.value}</span>
              </li>
            ))}
          </ul>
        )}

        {(stats.length > 0 || action) && (
          <div className="mt-4 mb-1 flex items-center justify-between gap-3">
            <dl className="flex items-center gap-4 text-sm font-medium">
              {stats.map((s) => (
                <div key={s.label} className="flex items-center gap-1" title={s.label}>
                  <dt className="sr-only">{s.label}</dt>
                  <s.icon aria-hidden="true" className="size-4 text-muted-foreground" />
                  <dd className="tabular-nums">{s.value}</dd>
                </div>
              ))}
            </dl>
            {action}
          </div>
        )}
      </div>
    </article>
  );
}

/** زر الإجراء بشكل الحبّة (الرابط أو الزر يُمرَّر كما هو) */
export const profileActionClass = "press-feedback inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-muted/50 px-5 py-2 text-sm font-semibold text-primary transition-colors hover:bg-muted";
