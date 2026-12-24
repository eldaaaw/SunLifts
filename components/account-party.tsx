"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { cn } from "cn";
import {
  ArrowDownToLine, ChevronRight, Download, FileSpreadsheet, FileText, HandCoins, Minus, Pencil, Phone, Plus, ReceiptText, Trash2, Undo2, Wallet,
} from "lucide-react";
import { Button } from "./ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger,
} from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { DatePicker } from "./date-picker";
import { PAmount, send } from "./payroll-dialogs";
import { BalanceText, type AccountsPerms } from "./accounts";
import { CUSTODY_ACTIONS, CustodyActionDialog, CustodyDialog, EntryDialog, PartyDialog, type CustodyActionKind, type Option } from "./account-dialogs";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { CUSTODY_STATUS, KIND, ROLE_LABEL, type Custody, type PartyEntry } from "@/lib/accounts-types";
import { entryDetailsText } from "@/lib/accounts-text";
import type { PartyStatement } from "@/lib/accounts";

const card = "rounded-3xl border border-slate-200 bg-white shadow-sm";
const EDITABLE = new Set(["received", "loan", "paid_for_us", "repayment", "custody_out", "custody_invoice", "custody_return", "custody_offset"]);

/** زر حذف بتأكيد */
function DeleteButton({ label, title, body, onConfirm, disabled }: { label: string; title: string; body: string; onConfirm: () => void; disabled?: boolean }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button type="button" aria-label={label} disabled={disabled}
          className="press-feedback inline-flex size-9 shrink-0 items-center justify-center rounded-full text-slate-300 hover:bg-red-50 hover:text-red-600"><Trash2 aria-hidden="true" className="size-4" /></button>
      </AlertDialogTrigger>
      <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
        <AlertDialogTitle className="text-lg font-bold">{title}</AlertDialogTitle>
        <AlertDialogDescription className="text-sm leading-relaxed text-muted-foreground">{body}</AlertDialogDescription>
        <div className="flex flex-col gap-2">
          <AlertDialogAction asChild><Button type="button" variant="destructive" className="h-11 w-full rounded-xl text-base font-bold" onClick={onConfirm}>حذف</Button></AlertDialogAction>
          <AlertDialogCancel asChild><Button type="button" variant="secondary" className="h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
const deleteNote = (e: PartyEntry) => e.kind === "claim_transfer" ? "يُلغى تحويل المطالبة، فتعود على العميل." : e.kind === "salary_deduction" ? "يُحذف الخصم من الرواتب معه." : "يتغيّر الرصيد بعد الحذف.";

/** كشف حساب شخص: رصيده، وعهده بإجراءات تصفيتها، وحركاته بالرصيد بعد كل حركة */
export function AccountParty({ perms, st, from, to, today, employees, canTax, canPayroll }: {
  perms: AccountsPerms; st: PartyStatement; from?: string; to?: string; today: string; employees: Option[]; canTax: boolean; canPayroll: boolean;
}) {
  const router = useRouter();
  const p = st.party;
  const [editing, setEditing] = useState(false);
  const [entry, setEntry] = useState<PartyEntry | "new" | null>(null);
  const [custody, setCustody] = useState<Custody | "new" | null>(null);
  const [action, setAction] = useState<{ c: Custody; a: CustodyActionKind } | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = () => router.refresh();
  const q = new URLSearchParams(Object.entries({ from, to }).filter(([, v]) => !!v) as [string, string][]).toString();
  const exportHref = (f: string) => `/api/accounts/${p.id}/statement?format=${f}${q ? `&${q}` : ""}`;
  const setRange = (patch: { from?: string; to?: string }) => {
    const sp = new URLSearchParams(Object.entries({ from, to, ...patch }).filter(([, v]) => !!v) as [string, string][]);
    router.replace(`/finance/accounts/${p.id}${sp.size ? `?${sp}` : ""}`, { scroll: false });
  };
  async function del(url: string, ok: string) {
    setBusy(true);
    try { await send(url, "DELETE"); toast.success(ok); refresh(); } catch (x) { toast.error((x as Error).message); } finally { setBusy(false); }
  }
  const open = st.custodies.filter((c) => c.status !== "closed"), closed = st.custodies.filter((c) => c.status === "closed");

  const entryRow = (e: PartyEntry, withBalance: boolean) => (
    <li key={e.id} className="flex items-center gap-2 px-4 py-3 sm:px-5">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", KIND[e.kind].tone)}>{KIND[e.kind].label}</span>
          <bdi dir="ltr" className="text-xs tabular-nums text-slate-500">{slashDate(e.date)}</bdi>
        </p>
        {(entryDetailsText(e) || e.note) && <p className="mt-0.5 text-sm text-slate-700">{[entryDetailsText(e), e.note].filter(Boolean).join(" · ")}</p>}
        <p className="mt-0.5 text-xs text-muted-foreground">{[withBalance ? `الرصيد بعدها ${money(Math.abs(e.balance))}${e.balance > 0.004 ? " عليه" : e.balance < -0.004 ? " له" : ""}` : "",
          e.createdByName, e.updatedByName ? `عدّله ${e.updatedByName}` : ""].filter(Boolean).join(" · ")}</p>
      </div>
      <PAmount n={e.amount} className={cn("shrink-0 font-bold", KIND[e.kind].sign > 0 ? "text-amber-800" : KIND[e.kind].sign < 0 ? "text-violet-800" : "text-slate-600")} />
      {perms.edit && EDITABLE.has(e.kind) && (
        <button type="button" aria-label={`تعديل ${KIND[e.kind].label} ${slashDate(e.date)}`} disabled={busy} onClick={() => setEntry(e)}
          className="press-feedback inline-flex size-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-sky-50 hover:text-sky-700"><Pencil aria-hidden="true" className="size-4" /></button>
      )}
      {perms.delete && (
        <DeleteButton label={`حذف ${KIND[e.kind].label} ${slashDate(e.date)}`} disabled={busy} title={e.kind === "claim_transfer" ? "إلغاء التحويل؟" : "حذف الحركة؟"}
          body={`${KIND[e.kind].label} بتاريخ ${slashDate(e.date)} بمبلغ ${money(e.amount)} ⃁. ${deleteNote(e)}`}
          onConfirm={() => void del(`/api/accounts/entries/${e.id}`, e.kind === "claim_transfer" ? "أُلغي التحويل" : "حُذفت الحركة")} />
      )}
    </li>
  );

  const custodyCard = (c: Custody) => {
    const acts: CustodyActionKind[] = c.remaining > 0.004
      ? ["invoice", "return", ...(p.employeeId && canPayroll ? ["deduct" as const] : []), ...(st.totals.available > 0.004 ? ["offset" as const] : []), "topup"]
      : c.remaining < -0.004 ? ["payout", "invoice"] : ["invoice", "topup"];
    return (
      <article key={c.id} id={`custody-${c.number}`} className={cn(card, "scroll-mt-24 overflow-hidden", c.status === "overdue" && "border-red-200")}>
        <header className="flex flex-wrap items-start gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-1">
            <h3 className="flex flex-wrap items-center gap-2 font-semibold">عهدة رقم {c.number}
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", CUSTODY_STATUS[c.status].tone)}>{CUSTODY_STATUS[c.status].label}</span></h3>
            <p className="mt-0.5 text-xs text-slate-500">{[c.purpose, `صُرفت ${slashDate(c.issuedOn)}`, c.dueOn ? `التصفية ${slashDate(c.dueOn)}` : "بلا موعد تصفية"].filter(Boolean).join(" · ")}</p>
          </div>
          <dl className="grid grid-cols-3 gap-4 text-end text-sm">
            <div><dt className="text-xs text-slate-500">المصروف</dt><dd><PAmount n={c.issued} /></dd></div>
            <div><dt className="text-xs text-slate-500">المُصفّى</dt><dd><PAmount n={c.settled} /></dd></div>
            <div><dt className="text-xs text-slate-500">{c.remaining < -0.004 ? "له" : "المتبقي"}</dt><dd><PAmount n={Math.abs(c.remaining)} className="font-bold" /></dd></div>
          </dl>
        </header>
        {(perms.create || perms.edit || perms.delete) && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/50 px-4 py-2.5 sm:px-5">
            {perms.create && acts.map((a) => (
              <Button key={a} type="button" size="sm" variant={a === "invoice" ? "default" : "outline"} disabled={busy} onClick={() => setAction({ c, a })} className="h-9 rounded-full px-3.5">
                {a === "invoice" ? <ReceiptText data-icon="inline-start" /> : a === "return" ? <Undo2 data-icon="inline-start" /> : a === "topup" ? <Plus data-icon="inline-start" /> : a === "payout" ? <HandCoins data-icon="inline-start" /> : <Minus data-icon="inline-start" />}
                {CUSTODY_ACTIONS[a].title}
              </Button>
            ))}
            {perms.create && c.remaining > 0.004 && p.employeeId && !canPayroll && <span className="text-xs text-muted-foreground">الخصم من الراتب يحتاج صلاحية الرواتب</span>}
            {perms.create && c.remaining > 0.004 && !p.employeeId && <span className="text-xs text-muted-foreground">للخصم من الراتب اربطه بموظف من «البيانات»</span>}
            <span className="flex-1" />
            {perms.edit && <button type="button" aria-label={`تعديل العهدة رقم ${c.number}`} onClick={() => setCustody(c)} className="press-feedback inline-flex size-9 items-center justify-center rounded-full text-slate-400 hover:bg-sky-50 hover:text-sky-700"><Pencil aria-hidden="true" className="size-4" /></button>}
            {perms.delete && <DeleteButton label={`حذف العهدة رقم ${c.number}`} disabled={busy} title={`حذف العهدة رقم ${c.number}؟`}
              body="تُحذف العهدة بكل حركاتها، وخصوماتها من الرواتب إن وُجدت. فواتير المشتريات المسجلة منها في الضريبة تبقى."
              onConfirm={() => void del(`/api/accounts/custodies/${c.id}`, "حُذفت العهدة")} />}
          </div>
        )}
        <ul className="divide-y divide-slate-100">{c.entries.map((e) => entryRow(e, false))}</ul>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      <Link href="/finance/accounts" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"><ChevronRight aria-hidden="true" className="size-4" />الحسابات والعهد</Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="type-large-title flex flex-wrap items-center gap-2 text-slate-900">{p.name}
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">{ROLE_LABEL[p.role]}</span>
            {!p.active && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">موقوف</span>}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
            {p.phone && <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1 hover:text-primary"><Phone aria-hidden="true" className="size-3.5" /><bdi dir="ltr">{p.phone}</bdi></a>}
            {p.employeeName && <span>موظف: {p.employeeName}</span>}
            {p.clients.length > 0 && <span>تابع له: {p.clients.map((c, i) => <span key={c.id}>{i > 0 && "، "}<Link href={`/clients/${c.id}`} className="hover:text-primary hover:underline">{c.name}</Link></span>)}</span>}
            {p.note && <span>{p.note}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {perms.create && <Button type="button" onClick={() => setEntry("new")} className="h-10 rounded-xl text-sm"><Plus data-icon="inline-start" />حركة</Button>}
          {perms.create && <Button type="button" variant="outline" onClick={() => setCustody("new")} className="h-10 rounded-xl text-sm"><Wallet data-icon="inline-start" />صرف عهدة</Button>}
          {perms.edit && <Button type="button" variant="outline" onClick={() => setEditing(true)} className="h-10 rounded-xl text-sm"><Pencil data-icon="inline-start" />البيانات</Button>}
          {perms.export && <DropdownMenu dir="rtl">
            <DropdownMenuTrigger asChild><Button type="button" variant="outline" className="h-10 rounded-xl text-sm"><Download data-icon="inline-start" />كشف الحساب</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
              <DropdownMenuItem asChild><a href={exportHref("pdf")} download onClick={() => toast.info("جارٍ تجهيز ملف PDF…")}><FileText />PDF</a></DropdownMenuItem>
              <DropdownMenuItem asChild><a href={exportHref("xlsx")} download><FileSpreadsheet />Excel</a></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </header>

      <section aria-label="الرصيد" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className={cn(card, "p-4", st.totals.balance > 0.004 ? "border-amber-200 bg-amber-50/40" : st.totals.balance < -0.004 ? "border-violet-200 bg-violet-50/40" : "")}>
          <p className="text-sm text-slate-500">الرصيد</p><BalanceText n={st.totals.balance} className="mt-1 text-2xl [&_bdi]:text-2xl" />
          <p className="mt-1 text-xs text-slate-500">{st.totals.balance > 0.004 ? "عليه لنا" : st.totals.balance < -0.004 ? "له علينا" : "الحساب متوازن"}</p>
        </div>
        <div className={cn(card, "p-4")}><p className="text-sm text-slate-500">العهد المفتوحة ({open.filter((c) => c.remaining > 0.004).length})</p><PAmount n={st.totals.custodyOpen} className="mt-1 block text-2xl font-bold" />
          <p className="mt-1 text-xs text-slate-500">جزء من الرصيد حتى تُصفّى</p></div>
        <div className={cn(card, "p-4")}><p className="text-sm text-slate-500">له علينا خارج العهد</p><PAmount n={st.totals.available} className="mt-1 block text-2xl font-bold text-violet-800" />
          <p className="mt-1 text-xs text-slate-500">يمكن خصم متبقي العهدة منه</p></div>
      </section>

      {open.length > 0 && (
        <section aria-labelledby="cu-h" className="space-y-3">
          <h2 id="cu-h" className="text-lg font-semibold">العهد المفتوحة</h2>
          {open.map(custodyCard)}
        </section>
      )}

      <section aria-labelledby="st-h" className={card}>
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          <h2 id="st-h" className="text-lg font-semibold">كشف الحساب</h2>
          <div className="grid grid-cols-2 gap-2">
            <div><label htmlFor="ap-from" className="mb-1 block text-xs text-slate-500">من</label><DatePicker id="ap-from" value={from ?? ""} onChange={(v) => setRange({ from: v })} placeholder="البداية" /></div>
            <div><label htmlFor="ap-to" className="mb-1 block text-xs text-slate-500">إلى</label><DatePicker id="ap-to" value={to ?? ""} onChange={(v) => setRange({ to: v })} placeholder="اليوم" /></div>
          </div>
          {(from || to) && <Button type="button" variant="ghost" size="sm" onClick={() => router.replace(`/finance/accounts/${p.id}`, { scroll: false })}>كل الحركات</Button>}
        </div>
        <ul className="divide-y divide-slate-100">
          {from && <li className="flex justify-between px-4 py-2.5 text-sm text-slate-500 sm:px-5"><span>الرصيد الافتتاحي</span><BalanceText n={st.opening} /></li>}
          {[...st.entries].reverse().map((e) => entryRow(e, true))}
          {st.entries.length === 0 && <li className="flex flex-col items-center gap-2 px-6 py-10 text-center"><ArrowDownToLine aria-hidden="true" className="size-10 text-slate-200" strokeWidth={1.5} /><p className="text-sm text-slate-500">لا حركات{from || to ? " في هذه الفترة" : " بعد"}.</p></li>}
        </ul>
        {st.entries.length > 0 && (
          <dl className="grid grid-cols-3 gap-3 border-t border-slate-100 px-4 py-3 text-sm sm:px-5">
            <div><dt className="text-xs text-slate-500">عليه</dt><dd><PAmount n={st.totals.debit} className="font-semibold text-amber-800" /></dd></div>
            <div><dt className="text-xs text-slate-500">له</dt><dd><PAmount n={st.totals.credit} className="font-semibold text-violet-800" /></dd></div>
            <div><dt className="text-xs text-slate-500">الرصيد</dt><dd><BalanceText n={st.totals.closing} /></dd></div>
          </dl>
        )}
      </section>

      {closed.length > 0 && (
        <details className={cn(card, "group")}>
          <summary className="cursor-pointer list-none px-4 py-3 text-base font-semibold sm:px-5">العهد المُصفّاة ({closed.length})</summary>
          <div className="space-y-3 p-3">{closed.map(custodyCard)}</div>
        </details>
      )}

      {editing && <PartyDialog party={p} employees={employees} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); refresh(); }} />}
      {entry && <EntryDialog partyId={p.id} partyName={p.name} editing={entry === "new" ? undefined : entry} employees={employees} today={today}
        onClose={() => setEntry(null)} onSaved={() => { setEntry(null); refresh(); }} />}
      {custody && <CustodyDialog partyId={p.id} partyName={p.name} custody={custody === "new" ? undefined : custody} today={today}
        onClose={() => setCustody(null)} onSaved={() => { setCustody(null); refresh(); }} />}
      {action && <CustodyActionDialog custody={action.c} action={action.a} partyName={p.name} employeeName={p.employeeName} available={st.totals.available} today={today} canTax={canTax}
        onClose={() => setAction(null)} onSaved={() => { setAction(null); refresh(); }} />}
    </div>
  );
}
