import { ChevronLeft, Inbox } from "lucide-react";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { fmtDateTime } from "@/components/archive-ui";
import { installmentsPhrase, PAYMENT_LABEL, type Tracking } from "@/lib/tracking-labels";
import { PRIORITY_LABEL, TICKET_LABEL, type Ticket } from "@/lib/tickets";

/* أقسام لوحة العقد (تُرسم في الخادم). كل قائمة بأسلوب القوائم المجمّعة: خلفية رمادية خفيفة وفواصل رفيعة بلا حدود */

export const sectionCard = "rounded-3xl bg-white p-6 shadow-sm ring-1 ring-black/5";
const dot = (tone: string) => <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${tone}`} />;

/** بلاغات عميل العقد: المفتوحة أولاً ثم المغلقة، كل صف يفتح لوحة البلاغات */
export function ContractTickets({ tickets }: { tickets: Ticket[] }) {
  if (tickets.length === 0) {
    return (
      <div className="flex flex-col items-center rounded-2xl bg-secondary/40 px-4 py-8 text-center">
        <Inbox aria-hidden="true" className="size-7 text-muted-foreground/60" strokeWidth={1.5} />
        <p className="mt-2 font-semibold">لا توجد بلاغات لهذا العميل</p>
        <a href="/tickets" className="mt-2 inline-flex min-h-9 items-center gap-0.5 rounded-full px-3 text-sm font-medium text-primary hover:bg-primary/5">فتح البلاغات<ChevronLeft aria-hidden="true" className="size-4" /></a>
      </div>
    );
  }
  const open = tickets.filter((t) => t.status !== "resolved"), closed = tickets.filter((t) => t.status === "resolved");
  const list = (title: string, items: Ticket[]) => items.length > 0 && (
    <section aria-label={title} className="space-y-2">
      <h3 className="px-1 text-xs font-medium text-muted-foreground">{title} ({items.length})</h3>
      <ul className="divide-y divide-black/5 rounded-2xl bg-secondary/40">
        {items.map((t) => (
          <li key={t.id}>
            <a href="/tickets" className="flex items-start gap-3 px-4 py-3 text-sm transition-colors hover:bg-black/[0.03]">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{t.description}</span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">#{t.number} · {t.location} · <time dateTime={t.createdAt}>{fmtDateTime(t.createdAt)}</time></span>
              </span>
              <span className="shrink-0 text-end text-xs text-muted-foreground">
                <span className="block">{TICKET_LABEL[t.status]}</span>
                <span className="block">{PRIORITY_LABEL[t.priority]}</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
  return <div className="space-y-5">{list("مفتوحة", open)}{list("مغلقة", closed)}</div>;
}

/**
 * ملخص السداد من السجل المالي (contract_balances): القيمة قبل الضريبة، والمستحق شاملها، والمسدَّد (المقبوض + المسدَّد خارج النظام)
 * والمتبقي، والرصيد الدائن إن زاد المسدَّد على المستحق. خطة الدفعات: المغطّى منها بما سُدِّد. العقد غير المعتمد: لا مستحق بعد.
 */
export function PaymentBreakdown({ tracking, children }: { tracking: Tracking; children?: React.ReactNode }) {
  const { paymentStatus: status, paymentNote: note, remindOn, balance: b } = tracking;
  const inst = b && tracking.installmentsTotal >= 2
    ? `${Math.min(tracking.installmentsPaid, tracking.installmentsTotal)} من ${installmentsPhrase(tracking.installmentsTotal)}` : "";
  const pct = b ? (b.billable > 0 ? Math.min(100, Math.round((b.settled / b.billable) * 100)) : 100) : null;
  const tone = status === "paid" ? "bg-green-500" : status === "partial" ? "bg-amber-500" : "bg-red-500";
  const amount = (v: number) => <><bdi dir="ltr" className="tabular-nums">{money(v)}</bdi> <span className="text-sm font-normal text-muted-foreground">⃁</span></>;
  const card = "rounded-2xl bg-secondary/40 p-4";
  return (
    <div className="space-y-5">
      {!b ? <p className="rounded-2xl bg-secondary/40 p-4 text-sm text-muted-foreground">يُحسب السداد بعد اعتماد العقد.</p> : (
        <dl className="grid gap-3 sm:grid-cols-3">
          <div className={card}><dt className="text-xs text-muted-foreground">المستحق (شامل الضريبة)</dt><dd className="mt-1 text-xl font-bold">{amount(b.billable)}</dd>
            <dd className="mt-1 text-xs text-muted-foreground">القيمة قبل الضريبة <bdi dir="ltr" className="tabular-nums">{money(b.valueNet)}</bdi> · الضريبة <bdi dir="ltr" className="tabular-nums">{b.vatRate}%</bdi></dd></div>
          <div className={card}><dt className="text-xs text-muted-foreground">المسدَّد</dt><dd className="mt-1 text-xl font-bold">{amount(b.settled)}</dd>
            {b.openingPaid > 0 && <dd className="mt-1 text-xs text-muted-foreground">منه خارج النظام <bdi dir="ltr" className="tabular-nums">{money(b.openingPaid)}</bdi></dd>}</div>
          <div className={card}><dt className="text-xs text-muted-foreground">{b.credit > 0 ? "رصيد دائن للعميل" : "المتبقي"}</dt>
            <dd className={`mt-1 text-xl font-bold ${b.credit > 0 ? "text-sky-700" : ""}`}>{amount(b.credit > 0 ? b.credit : b.outstanding)}</dd>
            {b.credit > 0 && <dd className="mt-1 text-xs text-muted-foreground">سُدِّد أكثر من المستحق</dd>}</div>
        </dl>
      )}
      <div className="space-y-2">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="inline-flex items-center gap-1.5 font-medium">{dot(tone)}{PAYMENT_LABEL[status]}</span>
          {inst && <span className="text-muted-foreground">الدفعات المغطّاة <span className="tabular-nums">{inst}</span></span>}
          {remindOn && status !== "paid" && <span className="text-muted-foreground">تذكير السداد <bdi dir="ltr" className="tabular-nums">{slashDate(remindOn)}</bdi></span>}
        </p>
        {pct !== null && (
          <div role="img" aria-label={`نسبة السداد ${pct}%`} className="h-2 overflow-hidden rounded-full bg-secondary">
            <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(pct, 0)}%` }} />
          </div>
        )}
        {b?.openingNote && b.openingPaid > 0 && <p className="rounded-xl bg-secondary/40 px-3.5 py-2.5 text-sm"><span className="font-semibold">المسدَّد خارج النظام: </span>{b.openingNote}</p>}
        {note && <p className="rounded-xl bg-secondary/40 px-3.5 py-2.5 text-sm"><span className="font-semibold">ملاحظة السداد: </span>{note}</p>}
      </div>
      {children}
    </div>
  );
}
