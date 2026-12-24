import Link from "next/link";
import { ChevronRight, FileText } from "lucide-react";
import type { AgentSummary, CommissionLine, Payment } from "@/lib/agents";
import { money } from "@/lib/totals";
import { AgentActiveSwitch, AgentContractCard, AgentEditDialog } from "./agent-profile";

type Agent = { id: string; name: string; phone: string; defaultPercent: number | null; active: boolean };
const contractsLabel = (n: number) => (n === 0 ? "لا عقود" : n === 1 ? "عقد واحد" : n === 2 ? "عقدان" : n <= 10 ? `${n} عقود` : `${n} عقداً`);

/** ملف المندوب: بطاقة ملخص واحدة، بيانات للقراءة (التعديل في نافذة)، ثم عقوده. الصلاحيات والبيانات من الصفحة */
export function AgentProfileView({ agent, summary: s, lines, payments, manage, today }: {
  agent: Agent; summary: AgentSummary; lines: CommissionLine[]; payments: Record<string, Payment[]>; manage: boolean; today: string;
}) {
  const due = s.balance > 0.004;
  const stats = [
    { label: "عقوده المعتمدة", value: String(s.contracts), money: false },
    { label: "إجمالي العمولة", value: money(s.commissionTotal), money: true },
    { label: "المُسلَّم", value: money(s.paidTotal), money: true },
    { label: "الرصيد المستحق", value: money(Math.max(0, s.balance)), money: true, warn: due },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/agents" className="-ms-1 inline-flex min-h-9 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline">
        <ChevronRight aria-hidden="true" className="size-4" />المناديب
      </Link>

      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <span aria-hidden="true" className="flex size-16 shrink-0 items-center justify-center rounded-full bg-sky-100 text-2xl font-bold text-sky-700">{agent.name.trim().charAt(0)}</span>
          <div className="min-w-0">
            <h1 className="type-large-title truncate">{agent.name}</h1>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <span aria-hidden="true" className={`size-2 rounded-full ${agent.active ? "bg-green-500" : "bg-slate-400"}`} />
              {agent.active ? "نشط" : "موقوف"}
              <span aria-hidden="true">·</span>
              {contractsLabel(lines.length)}
            </p>
          </div>
        </div>
        {manage && <AgentEditDialog agent={agent} hasContracts={lines.length > 0} />}
      </header>

      {/* بطاقة ملخص واحدة: الأرقام محاذاة لبداية السطر (اليمين) كما يقرؤها العربي */}
      <section aria-label="ملخص المندوب" className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl bg-border/50 shadow-sm ring-1 ring-black/5 sm:grid-cols-4">
        {stats.map((st) => (
          <div key={st.label} className={`p-5 text-start ${st.warn ? "bg-amber-50" : "bg-white"}`}>
            <p className={`text-sm font-medium ${st.warn ? "text-amber-900/70" : "text-muted-foreground"}`}>{st.label}</p>
            <p className={`mt-1.5 text-2xl font-bold tracking-tight ${st.warn ? "text-amber-800" : "text-foreground"}`}>
              <bdi dir="ltr" className="tabular-nums">{st.value}</bdi>
              {st.money && <span className={`ms-1 text-sm font-normal ${st.warn ? "text-amber-800/70" : "text-muted-foreground"}`}>⃁</span>}
            </p>
          </div>
        ))}
      </section>

      <section aria-labelledby="details-h">
        <h2 id="details-h" className="mb-2 px-1 text-sm font-medium text-muted-foreground">بيانات المندوب</h2>
        <dl className="divide-y divide-border/50 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
          <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5">
            <dt>الجوال</dt>
            <dd>{agent.phone ? <a href={`tel:${agent.phone.replace(/[^\d+]/g, "")}`} className="text-primary hover:underline"><bdi dir="ltr" className="tabular-nums">{agent.phone}</bdi></a> : <span className="text-muted-foreground">غير مسجل</span>}</dd>
          </div>
          <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5">
            <dt>النسبة الافتراضية</dt>
            <dd className="text-muted-foreground">{agent.defaultPercent == null ? "غير محددة" : <bdi dir="ltr" className="tabular-nums">{agent.defaultPercent}%</bdi>}</dd>
          </div>
          <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2.5">
            <dt>
              <label htmlFor="agent-active">نشط</label>
              <p id="agent-active-hint" className="text-xs text-muted-foreground">الموقوف لا يظهر عند إنشاء عقد جديد.</p>
            </dt>
            <dd>{manage ? <AgentActiveSwitch id={agent.id} active={agent.active} /> : <span className="text-muted-foreground">{agent.active ? "نعم" : "موقوف"}</span>}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="lines-h" className="space-y-3">
        <h2 id="lines-h" className="px-1 text-sm font-medium text-muted-foreground">عقوده ({lines.length})</h2>
        {lines.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl bg-white px-4 py-10 text-center shadow-sm ring-1 ring-black/5">
            <FileText aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
            <p className="mt-3 font-semibold">لا توجد عقود لهذا المندوب</p>
            <p className="mt-1 text-sm text-muted-foreground">اختره عند إنشاء عقد لتُحسب عمولته هنا.</p>
          </div>
        ) : (
          lines.map((l) => <AgentContractCard key={l.rootId} line={l} payments={payments[l.rootId] ?? []} manage={manage} today={today} />)
        )}
      </section>
    </div>
  );
}
