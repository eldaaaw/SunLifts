import { listDocuments } from "@/lib/archive";
import { filtersFromParams } from "@/lib/list-filters";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { listAgents } from "@/lib/agents";
import { currentUserForPage } from "@/lib/auth";
import { can, canAny, LIBRARY_VIEW, type Perm } from "@/lib/permissions";
import { CalendarDays, FileCheck2, FileClock, FileText, Library, Plus, StickyNote, UserRound, Wallet } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ReportDialog } from "@/components/report-dialog";
import { DocToolbar } from "@/components/doc-toolbar";
import { DocRowMenu } from "@/components/doc-row-menu";
import { ImportContractsModal } from "@/components/import-contracts-modal";
import { DocListMobileActions } from "@/components/doc-list-mobile-actions";
import { btn } from "@/components/archive-ui";
import { PAYMENT_LABEL, QUOTE_LABEL, QUOTE_PAYMENT_LABEL, STATE_LABEL } from "@/lib/tracking-labels";
import type { ArchiveRow } from "@/lib/archive";
import { ContractNumber } from "@/components/contract-number";
import { PageNav } from "@/components/page-nav";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/**
 * قائمة وثائق من نوع واحد (العقود أو عروض الأسعار) بمرشحاتها وترقيمها وسجل مراجعاتها.
 * العقود وعروض الأسعار قائمتان منفصلتان تماماً، لكل منهما مرشحاتها (السداد وحالة العقد، أو حالة العرض والدفع).
 */
export async function DocList({ type, searchParams }: { type: "contract" | "quote"; searchParams: SP }) {
  const isContract = type === "contract";
  const me = await currentUserForPage();
  const canEdit = can(me, (isContract ? "contracts.edit" : "quotes.edit") as Perm);
  const canCreate = can(me, (isContract ? "contracts.create" : "quotes.create") as Perm);
  const canExport = can(me, (isContract ? "contracts.export" : "quotes.export") as Perm);
  const canAgents = isContract && can(me, "agents.view");
  const agents = canAgents ? await listAgents(true) : [];
  const canCancel = isContract && can(me, "contracts.cancel"), canDelete = can(me, isContract ? "contracts.delete" : "quotes.delete");   // الحذف النهائي (والخادم يطلب الرقم السري)
  const base = isContract ? "/contracts" : "/quotes";
  const f = { ...filtersFromParams(type, (k) => one(searchParams[k])), page: Number(one(searchParams.page)) || 1 };
  const { rows, total, page, pages } = await listDocuments(f);
  const filtered = Boolean(f.q || f.state || f.from || f.to || f.pay || f.cstate || f.qstatus || f.qpay || f.agent);

  const qs = (p?: number) => {
    const s = new URLSearchParams();
    if (f.q) s.set("q", f.q);
    if (f.state) s.set("state", f.state);
    if (f.from) s.set("from", f.from);
    if (f.to) s.set("to", f.to);
    if (f.pay) s.set("pay", f.pay);
    if (f.cstate) s.set("cstate", f.cstate);
    if (f.qstatus) s.set("qstatus", f.qstatus);
    if (f.qpay) s.set("qpay", f.qpay);
    if (f.agent) s.set("agent", f.agent);
    if (p && p > 1) s.set("page", String(p));
    return s.toString();
  };
  const href = (p: number) => (qs(p) ? `${base}?${qs(p)}` : base);
  // مكتبة البنود: إجراء ثانوي في رأس صفحة العروض (أُزيلت من الشريط العلوي)
  const canCatalog = !isContract && canAny(me, LIBRARY_VIEW);

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3">
        <div>
          <h1 className="type-large-title">{isContract ? "العقود" : "عروض الأسعار"}</h1>
          <p className="mt-1 text-sm text-muted-foreground" aria-live="polite">
            {total === 0 ? "لا توجد نتائج" : `${total} ${isContract ? (total === 1 ? "عقد" : total === 2 ? "عقدان" : total <= 10 ? "عقود" : "عقداً") : (total === 1 ? "عرض" : total === 2 ? "عرضان" : total <= 10 ? "عروض" : "عرضاً")}${filtered ? " مطابقة" : ""}`}
          </p>
        </div>
        <div className="hidden flex-wrap items-center gap-2 md:flex">
          {canCatalog && (
            <Link href="/catalog" className="press-feedback flex min-h-11 items-center gap-2 rounded-xl bg-secondary/50 px-4 py-2 text-sm font-semibold text-secondary-foreground transition-colors hover:bg-secondary">
              <Library aria-hidden="true" className="size-4" />مكتبة البنود
            </Link>
          )}
          {can(me, "reports.view") && <ReportDialog kind={isContract ? "contracts" : "quotes"} baseQuery={qs()} agents={canAgents ? agents.map((a) => ({ id: a.id, name: a.name })) : undefined} scopeNote={filtered ? "يُطبَّق على نتائج البحث الحالية." : "يشمل كل الوثائق."} />}
        </div>
        {/* الجوال: «المزيد» (الاستيراد والتقرير) ثم «+» في طرف الرأس، بدل الأزرار الكبيرة */}
        <div className="flex shrink-0 items-center gap-2 md:hidden">
          {canCatalog && (
            <Link href="/catalog" aria-label="مكتبة البنود"
              className="press-feedback flex size-11 shrink-0 items-center justify-center rounded-full bg-secondary/60 text-foreground transition-colors hover:bg-secondary">
              <Library aria-hidden="true" className="size-5" />
            </Link>
          )}
          <DocListMobileActions kind={isContract ? "contracts" : "quotes"} baseQuery={qs()} agents={canAgents ? agents.map((a) => ({ id: a.id, name: a.name })) : undefined}
            scopeNote={filtered ? "يُطبَّق على نتائج البحث الحالية." : "يشمل كل الوثائق."} canImport={isContract && canCreate} canReport={can(me, "reports.view")} />
          {canCreate && (
            <Button asChild size="action" className="size-11 px-0">
              <a href={`/documents/new?type=${type}`} aria-label={isContract ? "عقد جديد" : "عرض سعر جديد"}><Plus className="size-5" /></a>
            </Button>
          )}
        </div>
      </header>

      <DocToolbar type={type} agents={canAgents ? agents.map((a) => ({ id: a.id, name: a.name, active: a.active })) : undefined}
        action={canCreate && (
          <div className="hidden flex-wrap items-center gap-2 md:flex">
            {/* استيراد العقود القديمة من CSV: إجراء ثانوي بجانب «عقد جديد» (على الجوال في رأس الصفحة) */}
            {isContract && <ImportContractsModal />}
            <Button asChild size="action">
              <a href={`/documents/new?type=${type}`}><Plus data-icon="inline-start" />{isContract ? "عقد جديد" : "عرض سعر جديد"}</a>
            </Button>
          </div>
        )} />

      {rows.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl bg-white px-4 py-12 text-center shadow-sm ring-1 ring-black/5">
          <FileText aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
          {filtered ? (
            <>
              <p className="mt-3 font-semibold">لا توجد نتائج مطابقة</p>
              <p className="mt-1 text-sm text-muted-foreground">جرّب كلمة أقصر أو أزل بعض المرشحات.</p>
              <a href={base} className={`${btn.secondary} mt-4 rounded-full`}>مسح البحث والمرشحات</a>
            </>
          ) : (
            <>
              <p className="mt-3 font-semibold">{isContract ? "لا توجد عقود بعد" : "لا توجد عروض أسعار بعد"}</p>
              <p className="mt-1 text-sm text-muted-foreground">{isContract ? "أنشئ أول عقد وسيظهر هنا." : "أنشئ أول عرض سعر وسيظهر هنا."}</p>
            </>
          )}
        </div>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.rootId}>
              <article className="relative rounded-2xl bg-white shadow-sm ring-1 ring-black/5 transition-shadow duration-200 hover:shadow-md has-[a[data-card-link]:focus-visible]:ring-2 has-[a[data-card-link]:focus-visible]:ring-primary motion-reduce:transition-none">
                <MobileDocCard r={r} isContract={isContract} showAgent={canAgents} />
                {/* الشاشة الواسعة: العميل ورقم الوثيقة والمدة، والمبلغ بارزاً في الطرف الآخر، و«المزيد» في الزاوية */}
                <div className="hidden items-start gap-3 ps-5 pe-14 pt-5 pb-4 md:flex">
                  {/* كتلة واحدة متقاربة: العميل، ثم رقم الوثيقة، ثم المدة */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <h2 className="text-lg font-bold leading-snug">
                      {/* الرابط يغطي البطاقة كلها: الضغط في أي مكان يفتح الوثيقة */}
                      <a data-card-link href={`/documents/${r.shownId}`} className="outline-none after:absolute after:inset-0 after:rounded-2xl after:content-['']">{r.clientName}</a>
                    </h2>
                    {/* الاسم الداخلي بجوار الرقم، بارزاً ليتعرّف الفريق على العقد بسرعة */}
                    <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted-foreground">
                      <ContractNumber serial={r.serialNumber} legacy={r.legacyNumber} fallback="بلا رقم" />
                      {r.internalName && <span className="font-semibold text-foreground"><span aria-hidden="true" className="me-2 font-normal text-muted-foreground">·</span>{r.internalName}</span>}
                    </p>
                    {/* عنوان العقد ثابت («عقد صيانة مصاعد سنوي») فلا يُعرض؛ عنوان العرض يصف موضوعه */}
                    {!isContract && r.title && r.title !== r.clientName && <p className="truncate text-sm text-muted-foreground">{r.title}</p>}
                    <p className="text-sm text-muted-foreground">
                      {isContract && r.startDate
                        ? <><span className="sr-only">المدة من {slashDate(r.startDate)} إلى {slashDate(r.endDate)}</span>
                            <bdi aria-hidden="true" dir="ltr" className="tabular-nums">{slashDate(r.startDate)} - {slashDate(r.endDate)}</bdi></>
                        : <bdi dir="ltr" className="tabular-nums">{slashDate(r.issueDate)}</bdi>}
                    </p>
                  </div>
                  <div className="shrink-0 text-end">
                    <p className="text-lg font-semibold text-primary"><bdi dir="ltr" className="tabular-nums">{money(r.total)}</bdi> <span className="text-sm">⃁</span></p>
                    <p className="text-xs text-muted-foreground">{isContract ? "قبل الضريبة" : "شامل الضريبة"}</p>
                  </div>
                  {/* «المزيد» مثبّت في زاوية نهاية البطاقة (اليسار في RTL)، بعيداً عن المبلغ */}
                  <div className="absolute top-3 end-3 z-10">
                    <DocRowMenu
                      doc={{ rootId: r.rootId, shownId: r.shownId, latestId: r.latestId, serial: r.serialNumber, state: r.state, revisions: r.revisions, cancelled: r.contractState === "cancelled", client: r.clientName }}
                      isContract={isContract} canEdit={canEdit} canExport={canExport} canCancel={canCancel} canDelete={canDelete}
                    />
                  </div>
                </div>

                {/* شريط سفلي هادئ: الحالات والملاحظة في البداية، والمندوب أو العقد المرتبط في النهاية */}
                <div className="hidden items-center justify-between gap-3 rounded-b-2xl border-t border-border/40 bg-secondary/20 px-4 py-2 text-sm text-muted-foreground md:flex">
                  {/* الحالات تفصلها المسافات وحدها، بلا خطوط */}
                  <ul className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1">
                    {statusItems(r, isContract).map((item, i) => <li key={i} className="flex min-w-0 items-center">{item}</li>)}
                  </ul>
                  {isContract && canAgents && r.agentName && (
                    <a href={`/agents/${r.agentId}`} className="relative z-10 inline-flex shrink-0 items-center gap-1.5 rounded hover:text-foreground hover:underline">
                      <UserRound aria-hidden="true" className="size-3.5" /><span className="sr-only">المندوب: </span>{r.agentName}
                    </a>
                  )}
                  {!isContract && r.linkedContractRootId && (
                    <a href={`/documents/${r.linkedContractRootId}`} className="relative z-10 shrink-0 rounded hover:text-foreground hover:underline">مرتبط بالعقد <bdi dir="ltr">{r.linkedContractSerial ?? "(مسودة)"}</bdi></a>
                  )}
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && <PageNav page={page} pages={pages} href={href} />}
    </div>
  );
}

/* ---------- بطاقة الجوال: تسلسل واضح، والبطاقة كلها رابط (إجراءات «المزيد» في صفحة الوثيقة) ---------- */
const PILL = { green: "bg-green-100 text-green-700", amber: "bg-amber-100 text-amber-800", red: "bg-red-100 text-red-700", blue: "bg-blue-50 text-blue-700", gray: "bg-slate-100 text-slate-600" } as const;

/** حالة واحدة جامعة للشارة: حالة الوثيقة أولاً (مسودة/مراجعة)، ثم حالة العقد أو العرض */
function primaryStatus(r: ArchiveRow, isContract: boolean): { label: string; tone: keyof typeof PILL } {
  if (r.state === "draft") return { label: "مسودة", tone: "gray" };
  if (r.state === "revising") return { label: "مراجعة قيد التحرير", tone: "amber" };
  if (isContract) {
    const s = r.contractState ?? "active";
    return { label: STATE_LABEL[s], tone: s === "cancelled" ? "red" : s === "pending" ? "amber" : "green" };
  }
  const q = r.quoteStatus ?? "prepared";
  return { label: QUOTE_LABEL[q], tone: q === "rejected" ? "red" : q === "approved" || q === "executed" ? "green" : q === "sent" ? "blue" : "gray" };
}

function MobileDocCard({ r, isContract, showAgent }: { r: ArchiveRow; isContract: boolean; showAgent: boolean }) {
  const st = primaryStatus(r, isContract);
  const live = r.state !== "draft" && r.contractState !== "cancelled";
  // الحالات الثانوية: أيقونة صغيرة ونص هادئ، والحرج وحده بلون خافت مميِّز
  const subs: React.ReactNode[] = [];
  if (isContract && live) {
    if (r.payment) subs.push(
      <span key="pay" className={r.payment === "unpaid" ? "text-red-600/90" : r.payment === "partial" ? "text-amber-700/90" : ""}>
        <Wallet aria-hidden="true" className="size-3.5" /><span className="sr-only">السداد: </span>{PAYMENT_LABEL[r.payment]}
        {r.payment === "unpaid" && r.remindOn && <> · <bdi dir="ltr" className="tabular-nums">{slashDate(r.remindOn)}</bdi></>}
        {r.installments && <> · <bdi dir="ltr" className="tabular-nums">{r.installments.paid}/{r.installments.total}</bdi></>}
      </span>);
    subs.push(r.cdFiledAt
      ? <span key="cd"><FileCheck2 aria-hidden="true" className="size-3.5" />المعاملة مرفوعة</span>
      : <span key="cd" className="text-amber-700/90"><FileClock aria-hidden="true" className="size-3.5" />المعاملة لم تُرفع</span>);
  }
  if (!isContract && r.quotePayment === "paid") subs.push(<span key="qp"><Wallet aria-hidden="true" className="size-3.5" />{QUOTE_PAYMENT_LABEL.paid}</span>);
  if (!isContract && r.quotePayment === "unpaid" && (r.quoteStatus === "approved" || r.quoteStatus === "executed"))
    subs.push(<span key="qp" className="text-red-600/90"><Wallet aria-hidden="true" className="size-3.5" />{QUOTE_PAYMENT_LABEL.unpaid}</span>);

  return (
    <div className="p-4 md:hidden">
      <p className="flex items-center justify-between gap-2">
        <ContractNumber serial={r.serialNumber} legacy={r.legacyNumber} fallback="بلا رقم" className="min-w-0 truncate text-xs text-muted-foreground" />
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${PILL[st.tone]}`}>{st.label}</span>
      </p>
      {/* اسم العميل بعرض البطاقة كله (أسماء المنشآت طويلة)، والمبلغ تحته */}
      <h2 className="mt-1.5 line-clamp-1 text-lg font-bold leading-snug text-primary">
        {/* الرابط يغطي البطاقة كلها */}
        <a data-card-link href={`/documents/${r.shownId}`} className="outline-none after:absolute after:inset-0 after:rounded-2xl after:content-['']">{r.clientName}</a>
      </h2>
      {r.internalName && <p className="truncate text-sm font-semibold text-foreground">{r.internalName}</p>}
      <p className="flex items-baseline gap-1.5">
        <span className="text-lg font-bold text-emerald-600"><bdi dir="ltr" className="tabular-nums">{money(r.total)}</bdi> <span className="text-sm">⃁</span></span>
        <span className="text-[10px] text-muted-foreground">{isContract ? "قبل الضريبة" : "شامل الضريبة"}</span>
      </p>
      {!isContract && r.title && r.title !== r.clientName && <p className="truncate text-sm text-muted-foreground">{r.title}</p>}
      <div className="mt-2 flex flex-col gap-1 border-t border-border/40 pt-2 text-xs text-muted-foreground [&>span]:flex [&>span]:items-center [&>span]:gap-1.5">
        <span>
          <CalendarDays aria-hidden="true" className="size-3.5 shrink-0" />
          {isContract && r.startDate
            ? <><span className="sr-only">المدة من {slashDate(r.startDate)} إلى {slashDate(r.endDate)}</span><bdi aria-hidden="true" dir="ltr" className="tabular-nums">{slashDate(r.startDate)} - {slashDate(r.endDate)}</bdi></>
            : <bdi dir="ltr" className="tabular-nums">{slashDate(r.issueDate)}</bdi>}
        </span>
        {isContract && showAgent && r.agentName && <span><UserRound aria-hidden="true" className="size-3.5 shrink-0" /><span className="sr-only">المندوب: </span>{r.agentName}</span>}
        {!isContract && r.linkedContractRootId && <span><FileText aria-hidden="true" className="size-3.5 shrink-0" />مرتبط بالعقد <bdi dir="ltr">{r.linkedContractSerial ?? "(مسودة)"}</bdi></span>}
      </div>
      {(subs.length > 0 || r.note) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1">
          {subs}
          {r.note && <span className="min-w-0 max-w-full"><StickyNote aria-hidden="true" className="size-3.5 shrink-0" /><span className="sr-only">ملاحظة: </span><span className="truncate">{r.note}</span></span>}
        </div>
      )}
    </div>
  );
}

/* ---------- حالة الوثيقة في سطر واحد: كل حالة نقطة لون ونص هادئ، والحرِج يُعرف بلون نقطته ---------- */
type Tone = "green" | "blue" | "amber" | "red" | "gray";
const DOT: Record<Tone, string> = { green: "bg-green-500", blue: "bg-blue-500", amber: "bg-amber-500", red: "bg-red-500", gray: "bg-slate-400" };
const Quiet = ({ tone, children, label }: { tone: Tone; children: React.ReactNode; label: string }) => (
  <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground" title={label}><span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOT[tone]}`} /><span><span className="sr-only">{label}: </span>{children}</span></span>
);

/** عناصر الشريط السفلي بالترتيب: حالة الوثيقة، حالة العقد، السداد، معاملة الدفاع المدني، ثم الملاحظة */
function statusItems(r: ArchiveRow, isContract: boolean): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  if (r.state === "draft") out.push(<Quiet tone="gray" label="حالة الوثيقة">مسودة</Quiet>);
  if (r.state === "revising") out.push(<Quiet tone="amber" label="حالة الوثيقة">مراجعة قيد التحرير</Quiet>);

  if (isContract) {
    if (r.contractState === "cancelled") out.push(<Quiet tone="red" label="حالة العقد">{STATE_LABEL.cancelled}</Quiet>);
    else {
      if (r.contractState) out.push(<Quiet tone={r.contractState === "active" ? "green" : "amber"} label="حالة العقد">{STATE_LABEL[r.contractState]}</Quiet>);
      if (r.payment === "paid") out.push(<Quiet tone="green" label="حالة السداد">{PAYMENT_LABEL.paid}</Quiet>);
      if (r.payment === "partial") out.push(<Quiet tone="amber" label="حالة السداد">{PAYMENT_LABEL.partial}{r.installments && <span className="ms-1">· سُدِّد <bdi dir="ltr" className="tabular-nums">{r.installments.paid}/{r.installments.total}</bdi></span>}</Quiet>);
      if (r.payment === "unpaid") out.push(
        <Quiet tone="red" label="حالة السداد">
          {PAYMENT_LABEL.unpaid}
          {r.remindOn && <span className="ms-1">· تذكير <bdi dir="ltr" className="tabular-nums">{slashDate(r.remindOn)}</bdi></span>}
        </Quiet>,
      );
      // المعاملة تخص العقد المعتمد فقط (لا تُرفع لمسودة ولا لملغى)
      if (r.state !== "draft") out.push(r.cdFiledAt
        ? <span title={`رُفعت في ${slashDate(r.cdFiledAt)}${r.cdRef ? ` · رقم ${r.cdRef}` : ""}`}><Quiet tone="green" label="معاملة الدفاع المدني">المعاملة: مرفوعة</Quiet></span>
        : <Quiet tone="amber" label="معاملة الدفاع المدني">المعاملة: لم يتم الرفع</Quiet>);
    }
  } else {
    const accepted = r.quoteStatus === "approved" || r.quoteStatus === "executed";
    if (r.quoteStatus) out.push(<Quiet tone={r.quoteStatus === "rejected" ? "red" : accepted ? "green" : r.quoteStatus === "sent" ? "blue" : "gray"} label="حالة العرض">{QUOTE_LABEL[r.quoteStatus]}</Quiet>);
    // الدفع يهم بعد التعميد فقط: غير المدفوع حينها بنقطة حمراء
    if (r.quotePayment === "paid") out.push(<Quiet tone="green" label="حالة الدفع">{QUOTE_PAYMENT_LABEL.paid}</Quiet>);
    if (r.quotePayment === "unpaid" && accepted) out.push(<Quiet tone="red" label="حالة الدفع">{QUOTE_PAYMENT_LABEL.unpaid}</Quiet>);
  }

  if (r.note) out.push(
    <span className="inline-flex min-w-0 items-center gap-1.5" title={r.note}>
      <StickyNote aria-hidden="true" className="size-3.5 shrink-0" /><span className="sr-only">ملاحظة: </span><span className="max-w-[18rem] truncate">{r.note}</span>
    </span>,
  );
  return out;
}
