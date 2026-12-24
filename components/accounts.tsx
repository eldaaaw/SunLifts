"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "cn";
import { AlertTriangle, ChevronLeft, FileSpreadsheet, HandCoins, Plus, Search, Users, Wallet } from "lucide-react";
import { Button } from "./ui/button";
import { Select } from "./ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import { DatePicker } from "./date-picker";
import { PAmount } from "./payroll-dialogs";
import { PartyDialog, type Option } from "./account-dialogs";
import { slashDate } from "@/lib/dates";
import { normalizeAr } from "@/lib/arabic-search";
import { CUSTODY_STATUS, METHODS, ROLE_LABEL, balanceWord, type Collection, type Custody, type PartySummary } from "@/lib/accounts-types";

export type AccountsPerms = { view: boolean; create: boolean; edit: boolean; delete: boolean; export: boolean };
type Filter = { from?: string; to?: string; method?: string; collector?: string };
const card = "rounded-3xl border border-slate-200 bg-white shadow-sm";
const round2 = (n: number) => Math.round(n * 100) / 100;

/** «عليه 2,000.00» بلون، أو «لا شيء» */
export function BalanceText({ n, className }: { n: number; className?: string }) {
  const w = balanceWord(n);
  if (!w) return <span className={cn("text-sm text-muted-foreground", className)}>لا شيء</span>;
  return (
    <span className={cn("inline-flex items-baseline gap-1.5", className)}>
      <span className={cn("text-xs font-medium", w === "عليه" ? "text-amber-700" : "text-violet-700")}>{w}</span>
      <PAmount n={Math.abs(n)} className={cn("font-bold", w === "عليه" ? "text-amber-800" : "text-violet-800")} />
    </span>
  );
}

/**
 * الحسابات الجارية والعهد والتحصيلات:
 *  - الحسابات: كل شخص برصيده (عليه لنا / له علينا) وعهده المفتوحة.
 *  - العهد: كل العهد بحالتها (مفتوحة، متأخرة التصفية، مُصفّاة).
 *  - التحصيلات: فلوس العملاء المقبوضة، ومن استلمها، وما حُوّل منها إلى أشخاص.
 */
export function Accounts({ perms, tab, parties, custodies, collections, filter, employees }: {
  perms: AccountsPerms; tab: string; parties: PartySummary[]; custodies: Custody[]; collections: Collection[]; filter: Filter; employees: Option[];
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<"all" | "owes" | "owed" | "custody">("all");
  const [cStatus, setCStatus] = useState<"active" | "all">("active");

  const owes = round2(parties.reduce((t, p) => t + Math.max(0, p.balance), 0));
  const owed = round2(parties.reduce((t, p) => t + Math.max(0, -p.balance), 0));
  const openCustody = custodies.filter((c) => c.status === "open" || c.status === "overdue");
  const overdue = openCustody.filter((c) => c.status === "overdue").length;
  const shown = useMemo(() => {
    const n = normalizeAr(q.trim());
    return parties.filter((p) => (!n || normalizeAr(`${p.name} ${p.phone} ${p.clients.map((c) => c.name).join(" ")}`).includes(n))
      && (only === "all" || (only === "owes" ? p.balance > 0.004 : only === "owed" ? p.balance < -0.004 : p.custodyOpen > 0.004)));
  }, [parties, q, only]);
  const custodyList = cStatus === "all" ? custodies : custodies.filter((c) => c.status !== "closed");

  const cash = collections.filter((c) => !c.transferTo);
  const sum = (l: Collection[]) => round2(l.reduce((t, c) => t + c.amount, 0));
  const byCollector = new Map<string, { name: string; total: number }>();
  for (const c of cash) {
    const k = c.collector?.id ?? "", e = byCollector.get(k) ?? { name: c.collector?.name ?? "الشركة مباشرة", total: 0 };
    e.total += c.amount; byCollector.set(k, e);
  }
  const setFilter = (patch: Filter) => {
    const next = { ...filter, ...patch };
    const sp = new URLSearchParams({ tab: "collections" });
    for (const [k, v] of Object.entries(next)) if (v) sp.set(k, v);
    router.replace(`/finance/accounts?${sp}`);
  };
  const exportQs = new URLSearchParams(Object.entries(filter).filter(([, v]) => !!v) as [string, string][]).toString();

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-primary">المالية</p>
          <h1 className="type-large-title text-slate-900">الحسابات والعهد</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">من عليه لنا ومن له علينا: مطالبات حُوّلت لأشخاص، وسلف، ومصروفات دفعوها عنّا، وعهد تُصفّى بالفواتير، وفلوس العملاء المقبوضة.</p>
        </div>
        {perms.create && <Button type="button" onClick={() => setAdding(true)} className="h-11 rounded-xl px-5 text-base font-semibold"><Plus data-icon="inline-start" />شخص جديد</Button>}
      </header>

      <section aria-label="الملخص" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className={cn(card, "p-4")}><p className="text-sm text-slate-500">على الأشخاص لنا</p><PAmount n={owes} className="mt-1 block text-2xl font-bold text-amber-800" /></div>
        <div className={cn(card, "p-4")}><p className="text-sm text-slate-500">علينا للأشخاص</p><PAmount n={owed} className="mt-1 block text-2xl font-bold text-violet-800" /></div>
        <div className={cn(card, "p-4", overdue && "border-red-200 bg-red-50/40")}>
          <p className="text-sm text-slate-500">العهد المفتوحة ({openCustody.length})</p>
          <PAmount n={round2(openCustody.reduce((t, c) => t + Math.max(0, c.remaining), 0))} className="mt-1 block text-2xl font-bold text-slate-900" />
          {overdue > 0 && <p className="mt-1 flex items-center gap-1 text-xs font-medium text-red-700"><AlertTriangle aria-hidden="true" className="size-3.5" />{overdue === 1 ? "عهدة متأخرة التصفية" : `${overdue} عهد متأخرة التصفية`}</p>}
        </div>
      </section>

      <Tabs defaultValue={tab} onValueChange={(v) => router.replace(v === "collections" ? `/finance/accounts?tab=collections${exportQs ? `&${exportQs}` : ""}` : `/finance/accounts?tab=${v}`, { scroll: false })} className="space-y-4">
        <TabsList aria-label="عرض الحسابات" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white/60 [&>button]:flex-1 [&>button]:justify-center">
          <TabsTrigger value="parties">الحسابات</TabsTrigger>
          <TabsTrigger value="custodies">العهد</TabsTrigger>
          <TabsTrigger value="collections">التحصيلات</TabsTrigger>
        </TabsList>

        {/* ---------- الحسابات ---------- */}
        <TabsContent value="parties" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1">
              <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="ابحث عن شخص" placeholder="ابحث بالاسم أو الجوال أو العميل التابع…"
                className="h-11 w-full rounded-2xl border border-slate-200 bg-white pr-10 pl-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/40" />
            </div>
            <div className="flex gap-1.5" role="radiogroup" aria-label="تصفية">
              {([["all", "الكل"], ["owes", "عليهم"], ["owed", "لهم"], ["custody", "عندهم عهد"]] as const).map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={only === k} onClick={() => setOnly(k)}
                  className={cn("h-9 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset", only === k ? "bg-primary text-primary-foreground ring-primary" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50")}>{l}</button>
              ))}
            </div>
          </div>
          {parties.length === 0 ? (
            <div className={cn(card, "flex flex-col items-center gap-3 px-6 py-14 text-center")}>
              <Users aria-hidden="true" className="size-12 text-slate-200" strokeWidth={1.5} />
              <p className="max-w-md text-sm text-slate-600">لا يوجد أشخاص بعد. أضف المالك أو الوسيط أو الموظف الذي تتعامل معه بالمال، ثم سجّل حركاته أو اصرف له عهدة.</p>
              {perms.create && <Button type="button" onClick={() => setAdding(true)} className="rounded-xl"><Plus data-icon="inline-start" />شخص جديد</Button>}
            </div>
          ) : (
            <ul className={cn(card, "divide-y divide-slate-100 overflow-hidden")}>
              {shown.map((p) => (
                <li key={p.id}>
                  <Link href={`/finance/accounts/${p.id}`} className={cn("flex items-center gap-3 px-4 py-3.5 hover:bg-sky-50/50 sm:px-5", !p.active && "opacity-60")}>
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900">{p.name}</span>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{ROLE_LABEL[p.role]}</span>
                        {!p.active && <span className="text-[11px] text-slate-400">موقوف</span>}
                        {p.custodyOverdue > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">عهدة متأخرة</span>}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {[p.clients.length ? `تابع له: ${p.clients.map((c) => c.name).join("، ")}` : "", p.custodyOpen > 0.004 ? "عنده عهدة مفتوحة" : "",
                          p.lastAt ? `آخر حركة ${slashDate(p.lastAt)}` : "لا حركات"].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="shrink-0 text-end">
                      <BalanceText n={p.balance} />
                      {p.custodyOpen > 0.004 && <p className="text-xs text-slate-500">منها عهدة <bdi dir="ltr" className="tabular-nums">{p.custodyOpen.toFixed(2)}</bdi></p>}
                    </div>
                    <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-slate-300" />
                  </Link>
                </li>
              ))}
              {shown.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-500">لا نتائج.</li>}
            </ul>
          )}
        </TabsContent>

        {/* ---------- العهد ---------- */}
        <TabsContent value="custodies" className="space-y-3">
          <div className="flex gap-1.5" role="radiogroup" aria-label="حالة العهد">
            {([["active", "المفتوحة والمتأخرة"], ["all", "كل العهد"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="radio" aria-checked={cStatus === k} onClick={() => setCStatus(k)}
                className={cn("h-9 rounded-full px-3.5 text-sm font-medium ring-1 ring-inset", cStatus === k ? "bg-primary text-primary-foreground ring-primary" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50")}>{l}</button>
            ))}
          </div>
          {custodyList.length === 0 ? (
            <div className={cn(card, "flex flex-col items-center gap-3 px-6 py-12 text-center")}>
              <Wallet aria-hidden="true" className="size-12 text-slate-200" strokeWidth={1.5} />
              <p className="text-sm text-slate-500">{cStatus === "active" ? "لا عهد مفتوحة." : "لا عهد بعد."} تُصرف العهدة من صفحة الشخص.</p>
            </div>
          ) : (
            <ul className={cn(card, "divide-y divide-slate-100 overflow-hidden")}>
              {custodyList.map((c) => (
                <li key={c.id}>
                  <Link href={`/finance/accounts/${c.partyId}#custody-${c.number}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-sky-50/50 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">عهدة رقم {c.number}</span><span className="text-slate-500">· {c.partyName}</span>
                        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", CUSTODY_STATUS[c.status].tone)}>{CUSTODY_STATUS[c.status].label}</span>
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {[c.purpose, `صُرفت ${slashDate(c.issuedOn)}`, c.dueOn ? `التصفية ${slashDate(c.dueOn)}` : ""].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="shrink-0 text-end text-sm">
                      <p><span className="text-xs text-slate-500">المتبقي </span><PAmount n={c.remaining} className="font-bold" /></p>
                      <p className="text-xs text-slate-500">من <bdi dir="ltr" className="tabular-nums">{c.issued.toFixed(2)}</bdi></p>
                    </div>
                    <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-slate-300" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        {/* ---------- التحصيلات ---------- */}
        <TabsContent value="collections" className="space-y-4">
          <div className={cn(card, "grid grid-cols-2 gap-3 p-4 sm:grid-cols-4")}>
            <div><label htmlFor="co-from" className="mb-1 block text-xs font-medium text-slate-500">من</label><DatePicker id="co-from" value={filter.from ?? ""} onChange={(v) => setFilter({ from: v })} placeholder="البداية" /></div>
            <div><label htmlFor="co-to" className="mb-1 block text-xs font-medium text-slate-500">إلى</label><DatePicker id="co-to" value={filter.to ?? ""} onChange={(v) => setFilter({ to: v })} placeholder="اليوم" /></div>
            <div><label htmlFor="co-method" className="mb-1 block text-xs font-medium text-slate-500">الطريقة</label>
              <Select id="co-method" value={filter.method ?? ""} onChange={(e) => setFilter({ method: e.target.value })}>
                <option value="">كل الطرق</option>{[...METHODS, "تحويل ذمة"].map((m) => <option key={m} value={m}>{m}</option>)}
              </Select></div>
            <div><label htmlFor="co-col" className="mb-1 block text-xs font-medium text-slate-500">استلمها</label>
              <Select id="co-col" value={filter.collector ?? ""} onChange={(e) => setFilter({ collector: e.target.value })}>
                <option value="">الكل</option>{parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select></div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className={cn(card, "p-4")}><p className="text-sm text-slate-500">المحصّل فعلياً ({cash.length})</p><PAmount n={sum(cash)} className="mt-1 block text-2xl font-bold text-emerald-700" /></div>
            <div className={cn(card, "p-4")}>
              <p className="text-sm text-slate-500">حسب المستلم</p>
              <ul className="mt-1 space-y-0.5 text-sm">{[...byCollector.values()].sort((a, b) => b.total - a.total).slice(0, 4).map((x) => (
                <li key={x.name} className="flex justify-between gap-2"><span className="truncate">{x.name}</span><PAmount n={round2(x.total)} /></li>))}
                {byCollector.size === 0 && <li className="text-slate-400">—</li>}</ul>
            </div>
            <div className={cn(card, "p-4")}><p className="text-sm text-slate-500">مطالبات حُوّلت لأشخاص</p><PAmount n={sum(collections.filter((c) => c.transferTo))} className="mt-1 block text-2xl font-bold text-sky-800" />
              <p className="text-xs text-slate-500">ليست نقداً مستلماً: صارت على أشخاص</p></div>
          </div>
          <section aria-label="قائمة التحصيلات" className={card}>
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
              <h2 className="text-lg font-semibold">التحصيلات <span className="text-sm font-normal text-muted-foreground">({collections.length})</span></h2>
              {perms.export && collections.length > 0 && (
                <Button asChild variant="outline" className="h-10 rounded-xl text-sm"><a href={`/api/accounts/collections${exportQs ? `?${exportQs}` : ""}`}><FileSpreadsheet data-icon="inline-start" />Excel</a></Button>
              )}
            </div>
            {collections.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center"><HandCoins aria-hidden="true" className="size-10 text-slate-200" strokeWidth={1.5} /><p className="text-sm text-slate-500">لا تحصيلات في هذه الفترة.</p></div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {collections.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold">{c.clientName}</span>
                        <bdi dir="ltr" className="text-xs tabular-nums text-slate-500">{slashDate(c.date)}</bdi>
                        {c.transferTo ? <Link href={`/finance/accounts/${c.transferTo.id}`} className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 hover:underline">محوّلة إلى {c.transferTo.name}</Link>
                          : c.collector ? <Link href={`/finance/accounts/${c.collector.id}`} className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:underline">استلمها {c.collector.name}</Link> : null}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">
                        {[c.invoiceNumber ? `مطالبة #${c.invoiceNumber}` : "", c.contractSerial, c.method, c.reference, c.receivedBy ? `سجّله ${c.receivedBy}` : ""].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    {c.contractDocId ? <Link href={`/documents/${c.contractDocId}`} className="shrink-0"><PAmount n={c.amount} className="font-bold" /></Link> : <PAmount n={c.amount} className="shrink-0 font-bold" />}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </TabsContent>
      </Tabs>

      {adding && <PartyDialog party={null} employees={employees} onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); router.push(`/finance/accounts/${id}`); }} />}
    </div>
  );
}
