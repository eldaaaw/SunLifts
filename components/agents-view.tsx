import { ChevronLeft, CircleCheck, Clock, Users, Wallet } from "lucide-react";
import type { AgentSummary } from "@/lib/agents";
import { money } from "@/lib/totals";
import { AddAgentDialog } from "./commission-ui";
import { ReportDialog } from "./report-dialog";

// ألوان هادئة للأحرف الأولى، ثابتة لكل اسم فيسهل تمييز المندوب بنظرة
const AVATARS = ["bg-sky-100 text-sky-700", "bg-violet-100 text-violet-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-indigo-100 text-indigo-700"];
const avatarTone = (name: string) => AVATARS[[...name].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % AVATARS.length];
const contractsLabel = (n: number) => (n === 0 ? "بلا عقود" : n === 1 ? "عقد واحد" : n === 2 ? "عقدان" : n <= 10 ? `${n} عقود` : `${n} عقداً`);

/** صفحة المناديب: ملخص العمولات وقائمة المناديب. الصلاحيات والبيانات تأتي من الصفحة */
export function AgentsView({ agents, manage, reports }: { agents: AgentSummary[]; manage: boolean; reports: boolean }) {
  const totals = agents.reduce((t, a) => ({ c: t.c + a.commissionTotal, p: t.p + a.paidTotal }), { c: 0, p: 0 });
  const bal = Math.max(0, Math.round((totals.c - totals.p) * 100) / 100);
  const due = bal > 0.004;
  const summary = [
    { label: "إجمالي العمولات", value: totals.c, Icon: Wallet, well: "bg-sky-50 text-sky-600", card: "bg-white ring-black/5", number: "text-foreground", text: "text-muted-foreground" },
    { label: "إجمالي المُسدَّد", value: totals.p, Icon: CircleCheck, well: "bg-green-50 text-green-600", card: "bg-white ring-black/5", number: "text-foreground", text: "text-muted-foreground" },
    // الرصيد المستحق يتلوّن بالكهرماني ما دام فيه مبلغ ينتظر التسليم
    due
      ? { label: "الرصيد المستحق", value: bal, Icon: Clock, well: "bg-amber-100 text-amber-700", card: "bg-amber-50 ring-amber-200/70", number: "text-amber-800", text: "text-amber-900/70" }
      : { label: "الرصيد المستحق", value: bal, Icon: Clock, well: "bg-slate-100 text-slate-500", card: "bg-white ring-black/5", number: "text-foreground", text: "text-muted-foreground" },
  ];

  return (
      <div className="space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="type-large-title">المناديب والعمولات</h1>
            <p className="mt-1 text-sm text-muted-foreground">تُحسب العمولات تلقائياً من العقود المعتمدة (قبل الضريبة). يُسجّل السداد على مراحل.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {reports && (
              <ReportDialog kind="agents" icon triggerClassName="press-feedback inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-foreground shadow-sm ring-1 ring-black/5 hover:bg-secondary" />
            )}
            {manage && <AddAgentDialog />}
          </div>
        </header>

        <section aria-label="ملخص العمولات" className="grid gap-3 sm:grid-cols-3">
          {summary.map(({ label, value, Icon, well, card, number, text }) => (
            <div key={label} className={`rounded-3xl p-5 shadow-sm ring-1 ${card}`}>
              <div className="flex items-center justify-between gap-3">
                <p className={`text-sm font-medium ${text}`}>{label}</p>
                <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${well}`}><Icon aria-hidden="true" className="size-5" /></span>
              </div>
              <p className="mt-3">
                <bdi dir="ltr" className={`text-3xl font-bold tracking-tight tabular-nums ${number}`}>{money(value)}</bdi>
                <span className={`ms-1.5 text-sm ${text}`}>⃁</span>
              </p>
            </div>
          ))}
        </section>

        <section aria-labelledby="list-h" className="space-y-2">
          <h2 id="list-h" className="px-1 text-sm font-medium text-muted-foreground">المناديب ({agents.length})</h2>
          {agents.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl bg-white px-4 py-12 text-center shadow-sm ring-1 ring-black/5">
              <Users aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
              <p className="mt-3 font-semibold">لا يوجد مناديب بعد</p>
              <p className="mt-1 text-sm text-muted-foreground">{manage ? "أضف مندوباً بزر «إضافة مندوب»، ثم اختره عند إنشاء عقد." : "سيظهر المناديب هنا عند إضافتهم."}</p>
            </div>
          ) : (
            <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
              {agents.map((a) => (
                <li key={a.id} className={`relative flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-secondary/40 has-[a:focus-visible]:bg-secondary/40 ${a.active ? "" : "opacity-60"}`}>
                  <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-full text-base font-bold ${avatarTone(a.name)}`}>{a.name.trim().charAt(0)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2">
                      {/* الرابط يغطي الصف كله */}
                      <a href={`/agents/${a.id}`} className="truncate font-semibold outline-none after:absolute after:inset-0 after:content-['']">{a.name}</a>
                      {!a.active && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">موقوف</span>}
                    </p>
                    {/* كل معلومة لا تنكسر، فيلتف السطر بين المعلومات لا داخلها */}
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground [&>*]:whitespace-nowrap">
                      {a.phone && <bdi dir="ltr" className="tabular-nums">{a.phone}</bdi>}
                      {a.defaultPercent != null && <span>نسبة <bdi dir="ltr" className="tabular-nums">{a.defaultPercent}%</bdi></span>}
                      <span>{contractsLabel(a.contracts)}</span>
                      {a.pendingDrafts > 0 && <span className="text-xs">(+{a.pendingDrafts} لم يُعتمد)</span>}
                    </p>
                  </div>
                  <dl className="hidden shrink-0 gap-6 text-sm md:flex">
                    <div className="w-28 text-end">
                      <dt className="text-xs text-muted-foreground">العمولة</dt>
                      <dd className="font-medium"><bdi dir="ltr" className="tabular-nums">{money(a.commissionTotal)}</bdi></dd>
                    </div>
                    <div className="w-28 text-end">
                      <dt className="text-xs text-muted-foreground">المُسدَّد</dt>
                      <dd className="font-medium"><bdi dir="ltr" className="tabular-nums">{money(a.paidTotal)}</bdi></dd>
                    </div>
                  </dl>
                  <div className="shrink-0 md:w-40 md:text-end"><BalanceBadge balance={a.balance} /></div>
                  <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/60" />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
  );
}

function BalanceBadge({ balance }: { balance: number }) {
  if (balance > 0.004) {
    return (
      <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
        مستحق <bdi dir="ltr" className="tabular-nums">{money(balance)}</bdi><span className="font-normal">⃁</span>
      </span>
    );
  }
  if (balance < -0.004) {
    return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-red-100 px-2.5 py-1 text-xs font-bold text-red-700">زيادة <bdi dir="ltr" className="tabular-nums">{money(-balance)}</bdi></span>;
  }
  return <span className="inline-flex items-center rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-700">مسدَّد</span>;
}
