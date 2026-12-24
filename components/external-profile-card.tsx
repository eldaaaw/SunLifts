import type { ReactNode } from "react";
import { Building2, Clock, Coins, MapPin, MessageCircle, Pencil, Phone, Star, Wallet, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { nameInitial } from "@/lib/arabic-search";
import { telNumber, waNumber } from "@/lib/phone";
import { AVAILABILITY_LABEL, AVAILABILITY_TONE, KIND_BADGE, KIND_LABEL, type ExternalContact } from "@/lib/external-labels";

/**
 * بطاقة ملف جهة خارجية تتكيّف مع النوع: «متعاون» (فني يُستدعى) أو «مورد» (شركة توريد).
 * الهوية في الأعلى، ثم اتصال وواتساب بعرضين متساويين، ثم شبكة البيانات، والتعاملات السابقة، والملاحظات.
 * المبالغ (المستحقات وتكلفة الزيارة) لا تُعرض إلا مع showMoney (لمن يدير المستخدمين؛ والخادم يحجبها عن غيره أصلاً).
 */
const jobsLabel = (n: number) => (n === 1 ? "أنجز مهمة واحدة" : n === 2 ? "أنجز مهمتين" : n <= 10 ? `أنجز ${n} مهام` : `أنجز ${n} مهمة`);
const dealingsLabel = (n: number) => (n === 1 ? "تعامل سابق واحد" : n === 2 ? "تعاملان سابقان" : n <= 10 ? `${n} تعاملات سابقة` : `${n} تعاملاً سابقاً`);
const sar = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n)} ⃁`;

function Box({ icon: Icon, title, children, tone }: { icon: LucideIcon; title: string; children: ReactNode; tone?: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-secondary/40 p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Icon aria-hidden="true" className="size-3.5 shrink-0" />{title}</p>
      <p className={cn("mt-1 truncate text-sm font-semibold", tone)}>{children}</p>
    </div>
  );
}

export function ExternalProfileCard({ c, showMoney, onEdit, items = [], extra, className }: { c: ExternalContact; showMoney: boolean; onEdit?: () => void; items?: string[]; extra?: ReactNode; className?: string }) {
  const supplier = c.kind === "supplier";
  const tel = telNumber(c.phone), wa = waNumber(c.phone);
  const dealings = c.history.length;
  const contactBtn = "press-feedback flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl text-sm font-semibold transition-colors";
  const off = "cursor-not-allowed bg-muted text-muted-foreground/60";

  return (
    <article className={cn("relative mx-auto w-full max-w-sm rounded-[2rem] bg-white p-5 shadow-sm", className)}>
      {onEdit && (
        <button type="button" onClick={onEdit} aria-label={`تعديل ${c.name}`}
          className="press-feedback absolute end-4 top-4 flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground">
          <Pencil className="size-4" />
        </button>
      )}

      {/* الهوية */}
      <div className="flex flex-col items-center text-center">
        <span aria-hidden="true" className={cn("flex size-20 items-center justify-center rounded-full text-3xl font-bold", supplier ? "bg-purple-50 text-purple-600" : "bg-orange-50 text-orange-600")}>
          {supplier ? <Building2 className="size-9" strokeWidth={1.75} /> : nameInitial(c.name)}
        </span>
        <h2 className="mt-3 text-xl font-bold">{c.name}</h2>
        <span className={cn("mt-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold", KIND_BADGE[c.kind])}>{KIND_LABEL[c.kind]}</span>
        {supplier && c.company && <p className="mt-1.5 text-sm font-medium text-muted-foreground">{c.company}</p>}
        {/* تقييم الإدارة: حبّة صفراء بالنجمة والرقم، أو «بلا تقييم» خافتة */}
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm">
          {c.rating !== null && c.rating > 0 ? (
            <span className="flex w-fit items-center gap-1.5 rounded-full bg-yellow-50 px-2 py-1">
              <Star aria-hidden="true" className="size-4 fill-yellow-400 text-yellow-400" />
              <span className="sr-only">تقييم الإدارة</span>
              <bdi dir="ltr" className="text-sm font-bold tabular-nums">{c.rating.toFixed(1)}</bdi>
            </span>
          ) : <span className="text-xs text-muted-foreground">بلا تقييم</span>}
          {dealings > 0 && <span className="text-muted-foreground">{supplier ? dealingsLabel(dealings) : jobsLabel(dealings)}</span>}
        </div>
      </div>

      {/* اتصال سريع */}
      <div className="mt-5 flex gap-3">
        {tel ? <a href={`tel:${tel}`} className={cn(contactBtn, "bg-blue-50 text-blue-600 hover:bg-blue-100")}><Phone aria-hidden="true" className="size-4" />اتصال</a>
          : <span aria-disabled="true" className={cn(contactBtn, off)}><Phone aria-hidden="true" className="size-4" />اتصال</span>}
        {wa ? <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={cn(contactBtn, "bg-green-50 text-green-600 hover:bg-green-100")}><MessageCircle aria-hidden="true" className="size-4" />واتساب</a>
          : <span aria-disabled="true" className={cn(contactBtn, off)}><MessageCircle aria-hidden="true" className="size-4" />واتساب</span>}
      </div>

      {/* البيانات الأساسية بحسب النوع */}
      <div className="mt-6 grid grid-cols-2 gap-3">
        <Box icon={Wrench} title={supplier ? "التخصص" : "المهنة"}>{c.trade || "—"}</Box>
        {showMoney && (
          <Box icon={Coins} title="المستحقات" tone={c.dues > 0 ? "text-red-500" : "text-muted-foreground"}>
            {c.dues > 0 ? <><bdi dir="ltr">{sar(c.dues)}</bdi> معلّقة</> : "لا مستحقات"}
          </Box>
        )}
        {supplier
          ? <Box icon={MapPin} title="الموقع">{c.location || "—"}</Box>
          : showMoney && <Box icon={Wallet} title="تكلفة الزيارة">{c.visitCost !== null ? <bdi dir="ltr">{sar(c.visitCost)}</bdi> : "—"}</Box>}
        <Box icon={Clock} title="حالة التوفر" tone={AVAILABILITY_TONE[c.availability]}>{AVAILABILITY_LABEL[c.availability]}</Box>
      </div>

      {/* بنود المكتبة التي يوفّرها المورد */}
      {items.length > 0 && (
        <section>
          <h3 className="mt-6 mb-2 text-sm font-semibold">بنود المكتبة</h3>
          <ul className="flex flex-wrap gap-2">
            {items.map((h, i) => <li key={i} className="max-w-full truncate rounded-lg bg-purple-50 px-3 py-1.5 text-xs font-medium text-purple-700">{h}</li>)}
          </ul>
        </section>
      )}

      {/* التعاملات السابقة */}
      {dealings > 0 && (
        <section>
          <h3 className="mt-6 mb-2 text-sm font-semibold">{supplier ? "التعاملات السابقة" : "المواقع السابقة"}</h3>
          <ul className="flex flex-wrap gap-2">
            {c.history.map((h, i) => <li key={i} className="max-w-full truncate rounded-lg bg-muted px-3 py-1.5 text-xs text-muted-foreground">{h}</li>)}
          </ul>
        </section>
      )}

      {/* سجل التعاملات على العقود (لمن يرى التكلفة) */}
      {extra}

      {/* ملاحظات الإدارة */}
      {c.note && (
        <section>
          <h3 className="mt-6 mb-2 text-sm font-semibold">ملاحظات إدارية</h3>
          <p className="rounded-xl border border-dashed border-border bg-muted/30 p-3 text-sm whitespace-pre-line text-muted-foreground">{c.note}</p>
        </section>
      )}
    </article>
  );
}
