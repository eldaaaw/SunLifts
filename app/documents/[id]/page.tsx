import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { partyOptions } from "@/lib/accounts";
import { db } from "@/lib/db";
import { loadDocument, renewalLinks } from "@/lib/documents";
import { getRevisions } from "@/lib/archive";
import { getCommission, listAgents } from "@/lib/agents";
import { getTracking } from "@/lib/tracking";
import { contractsOfClient, getLinkedContract, getQuoteTracking, linkedQuotes } from "@/lib/quote-tracking";
import { enabledAttachments, PART_LABEL, stripCosts, stripInternal, type Part } from "@/lib/attachments";
import { money } from "@/lib/totals";
import { todayRiyadh } from "@/lib/dates";
import { DocumentSheet } from "@/components/document-sheet";
import { ShareProvider } from "@/components/share-buttons";
import { DocumentHeader } from "@/components/document-header";
import { listDisclaimers } from "@/lib/disclaimer";
import { InternalNameQuickEdit, StateQuickEdit } from "@/components/contract-quick-edit";
import { DocumentFilesCard } from "@/components/document-files-card";
import Link from "next/link";
import { Building2, CircleAlert, Lock, MapPin, RefreshCw, User } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { CommissionEditDialog, PaymentForm, PaymentList } from "@/components/commission-ui";
import { CivilDefensePanel, TrackingEditor } from "@/components/tracking-ui";
import { QuoteTrackingEditor } from "@/components/quote-ui";
import { FitToWidth } from "@/components/fit-to-width";
import { CommissionBadge, ContractStateBadge, QuotePaymentBadge, QuoteStatusBadge, btn, fmtDateTime } from "@/components/archive-ui";
import { PAYMENT_LABEL, QUOTE_LABEL, STATE_LABEL, type Balance } from "@/lib/tracking-labels";
import { OpeningPaidEditor, SettleRemainingButton } from "@/components/balance-actions";
import { slashDate } from "@/lib/dates";
import { docPerm, metadataUser, pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ContractVisits } from '@/components/contract-visits';
import { AutoRefresh } from "@/components/auto-refresh";
import { ExternalCosts } from "@/components/external-costs";
import { FinancialLedgerPanel } from "@/components/financial-ledger-panel";
import { FinancialClaimButton } from "@/components/financial-claim-dialog";
import { AdjustmentList, CommissionAdjustmentModal } from "@/components/commission-adjustment-modal";
import { contractLedger, quoteClaims } from "@/lib/ledger";
import { claimLabel } from "@/lib/ledger-labels";
import { clientElevatorsByBuilding, contractElevators, ELEVATOR_REVIEW_LABEL, latestElevatorsCount, openElevatorReviews } from "@/lib/assets";
import { ContractBuildings } from "@/components/contract-buildings";
import { getAdjustments } from "@/lib/agents";
import { contractTicketOptions, contractTransactions } from "@/lib/external-transactions";
import { listExternalContacts } from "@/lib/external-contacts";
import { ContractTickets, PaymentBreakdown, sectionCard } from "@/components/contract-dashboard";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { clientTickets } from "@/lib/tickets-db";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const me = await metadataUser();
  const d = me ? await loadDocument((await params).id).catch(() => null) : null;
  if (!me || !d || !can(me, docPerm(d.docType, "view"))) return { title: "وثيقة" };
  const kind = d.docType === "contract" ? "عقد" : "عرض سعر";
  return { title: `${kind} ${d.serialNumber ?? "مسودة"}` };
}

export default async function DocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ part?: string; elevator?: string }> }) {
  const { id } = await params;
  await pageGuard();                     // الجلسة والإيقاف وكلمة المرور المؤقتة قبل أي استعلام؛ الصلاحية بنوع الوثيقة بعد تحميلها
  const { part: partParam, elevator: elevatorParam } = await searchParams;
  const [data, revs, rootQ] = await Promise.all([loadDocument(id), getRevisions(id), db.query(`select root_id, subtotal, total, confirmed_at from documents where id = $1`, [id])]);
  if (!data) notFound();
  const me = await pageGuard(docPerm(data.docType, "view"));
  const canEdit = can(me, docPerm(data.docType, "edit")), canCost = can(me, "costs.view");
  const canPay = can(me, "payments.manage"), canCancel = can(me, "contracts.cancel"), canDelete = can(me, "contracts.delete"), canDeleteQuote = can(me, "quotes.delete");
  const canCreate = can(me, docPerm(data.docType, "create")), canExport = can(me, docPerm(data.docType, "export"));
  const canAgents = can(me, "agents.view"), canAgentsManage = can(me, "agents.manage"), canTrackQuote = can(me, "quotes.track");
  const rootId = rootQ.rows[0].root_id as string;

  const atts = enabledAttachments(data);
  const isContract = data.docType === "contract";
  // عقد: يختار أحد مرفقاته | عرض سعر: نسخة العميل أو النسخة الداخلية (internal)
  const part: Exclude<Part, "bundle"> = (atts as string[]).includes(partParam ?? "") || (data.docType === "quote" && partParam === "internal" && canCost) ? (partParam as Exclude<Part, "bundle">) : "contract";
  // التكلفة داخلية: لا تصل إلى أي عرض لنسخة العميل، وتظهر فقط في النسخة الداخلية
  const view = stripInternal(part === "internal" ? data : stripCosts(data));   // المعاينة تطابق المطبوع: بلا اسم داخلي
  const [cm, agents, tracking] = isContract ? await Promise.all([canAgents ? getCommission(rootId) : null, canAgentsManage ? listAgents(true) : [], getTracking(rootId)]) : [null, [], null];

  // عروض الأسعار: حالتها وربطها بعقد | العقود: العروض المرتبطة بها
  const isQuote = data.docType === "quote";
  const qt = isQuote ? await getQuoteTracking(rootId) : null;
  const [qContracts, linkedContract, linked] = await Promise.all([
    isQuote && data.client.id ? contractsOfClient(data.client.id) : [],
    isQuote && qt?.contractRootId ? getLinkedContract(qt.contractRootId) : null,
    isContract ? linkedQuotes(rootId) : [],
  ]);

  // إرسال واتساب: مندوب العقد (للعقود)، وقائمة المناديب لعروض الأسعار لمن يملك صلاحية المناديب
  const shareAgent = data.status === "confirmed" && isContract
    ? (await db.query(`select a.name from commissions cm join agents a on a.id = cm.agent_id where cm.root_id = $1`, [rootId])).rows[0]?.name as string | undefined
    : undefined;
  const shareAgents = data.status === "confirmed" && isQuote && canAgents ? (await listAgents(false)).map((a) => ({ id: a.id, name: a.name })) : undefined;

  const pending = revs.find((r) => r.status === "draft" && r.revision > data.revision);
  const current = revs.find((r) => r.status === "confirmed");

  const card = "rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5";
  const internal = <span className="ms-2 rounded-full bg-secondary px-2 py-0.5 align-middle text-xs font-normal text-muted-foreground">داخلي · لا يُطبع</span>;
  const unpaid = isContract && data.status === "confirmed" && tracking?.paymentStatus === "unpaid" && tracking.state !== "cancelled";
  // عقد معاملة فقط: وسم داخلي (لا يُطبع) بدل تبويب الزيارات
  const noVisits = isContract && tracking?.periodicVisits === false;
  // قفل الاعتماد: الوثيقة المعتمدة لا تُعدَّل (يمنعه الـ Trigger)؛ التعديل بمراجعة جديدة
  const confirmedAt = rootQ.rows[0].confirmed_at as Date | null;
  const lockNote = data.status === "confirmed" && confirmedAt && (
    <span className="inline-flex items-center gap-1.5" title="الوثيقة المعتمدة مقفلة؛ التعديل بإنشاء مراجعة جديدة">
      <Lock aria-hidden="true" className="size-3.5" />معتمد ومقفل · <bdi dir="ltr" className="tabular-nums">{slashDate(confirmedAt.toISOString().slice(0, 10))}</bdi>
    </span>
  );
  const renewal = isContract ? await renewalLinks(rootId) : { renews: null, renewedBy: null };
  const dot = (tone: string, text: string) => <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className={`size-2 rounded-full ${tone}`} />{text}</span>;
  // في صف الحالات بنقطة زرقاء: لا يلتبس بالنجاح/التحذير ولا بالرمادي (مسودة / نسخة قديمة)
  const noVisitsBadge = noVisits && dot("bg-blue-500", "معاملة فقط");
  // رابط ملف العميل (لكل وثيقة عميل: client_id إلزامي)، لمن يفتح ملفات العملاء؛ وإلا يبقى الاسم نصاً
  const clientHref = data.client.id && can(me, "clients.manage") ? `/clients/${data.client.id}` : undefined;
  const clientLink = (cls = "") => clientHref ? (
    <Link href={clientHref} className={`inline-flex items-center gap-1 rounded text-sm text-blue-600 transition-all hover:text-blue-800 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${cls}`}>
      <User aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />{data.client.name}
    </Link>
  ) : null;
  const meta = (
    <>
      {clientLink("font-medium") ?? <span className="font-medium text-foreground">{data.client.name}</span>}
      {data.status === "draft" && dot("bg-slate-400", "مسودة")}
      {data.status === "superseded" && dot("bg-slate-400", "نسخة قديمة")}
      {data.status === "confirmed" && tracking && dot(tracking.state === "active" ? "bg-green-500" : tracking.state === "pending" ? "bg-amber-500" : "bg-red-500", STATE_LABEL[tracking.state])}
      {noVisitsBadge}
      {lockNote}
      {data.status === "confirmed" && qt && dot(qt.status === "rejected" ? "bg-red-500" : qt.status === "approved" || qt.status === "executed" ? "bg-green-500" : qt.status === "sent" ? "bg-blue-500" : "bg-slate-400", QUOTE_LABEL[qt.status])}
    </>
  );
  // تبويبات بأسلوب المفتاح المقسّم: النسخة الحالية مرفوعة بخلفية بيضاء
  const segment = (active: boolean) => `flex min-h-9 items-center whitespace-nowrap rounded-md px-3.5 text-sm font-medium transition-colors ${active ? "bg-white text-foreground shadow-sm ring-1 ring-black/5" : "text-muted-foreground hover:text-foreground"}`;
  const tabs: { href: string; label: string; active: boolean }[] = isQuote
    ? [{ href: `/documents/${id}`, label: "نسخة العميل", active: part === "contract" }, ...(canCost ? [{ href: "?part=internal", label: "النسخة الداخلية (التكلفة والربح)", active: part === "internal" }] : [])]
    : (["contract", ...atts] as const).map((p) => ({ href: p === "contract" ? `/documents/${id}` : `?part=${p}`, label: PART_LABEL[p], active: part === p }));

  // لوحة العقد التشغيلية: للعقود المصدَّرة (المعتمدة والقديمة). المسودة تبقى بمعاينتها لأنها بلا PDF بعد
  const dashboard = isContract && data.status !== "draft";
  const subtotal = Number(rootQ.rows[0].subtotal ?? 0);

  const cancelledBanner = isContract && tracking?.state === "cancelled" && (
    <div role="status" className="flex items-start gap-2.5 rounded-xl bg-red-50 px-3.5 py-3 text-sm text-red-900">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>هذا العقد ملغي، فلا يُحتسب في قيم لوحة المعلومات.</span>
    </div>
  );
  const unpaidBanner = unpaid && tracking && (
    <div role="status" className="flex items-start gap-2.5 rounded-xl bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
      <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span><b>لم يُسدَّد بعد</b>{tracking.remindOn ? <> · تذكير السداد <bdi dir="ltr" className="tabular-nums">{slashDate(tracking.remindOn)}</bdi></> : ""}. للعلم فقط، ويمكنك المتابعة بشكل طبيعي.</span>
    </div>
  );
  const cdPanel = isContract && tracking && data.status === "confirmed" && tracking.state !== "cancelled" &&
    <CivilDefensePanel rootId={rootId} initial={tracking} unpaid={tracking.paymentStatus === "unpaid"} canPay={canPay} />;

  // المندوب والعمولة: «تعديل» في رأس البطاقة، ثم المندوب، ثم شبكة صارمة للأرقام (العنوان فوق والقيمة تحت)
  const riyalSign = <span className="ms-1 text-sm font-normal text-muted-foreground">⃁</span>;
  const adjustments = cm ? await getAdjustments(rootId) : [];
  const commissionStats = cm ? [
    { label: "قيمة العقد (قبل الضريبة)", value: <><bdi dir="ltr">{money(cm.line.base)}</bdi>{riyalSign}</> },
    { label: cm.line.fixedAmount != null ? "طريقة الحساب" : "النسبة", value: cm.line.fixedAmount != null ? "مبلغ ثابت" : <bdi dir="ltr">{cm.line.percent}%</bdi> },
    ...(cm.line.adjustment ? [{ label: "التسويات", value: <bdi dir="ltr" className={cm.line.adjustment > 0 ? "text-green-700" : "text-red-700"}>{cm.line.adjustment > 0 ? "+" : "−"}{money(Math.abs(cm.line.adjustment))}</bdi> }] : []),
    { label: "العمولة", value: <><bdi dir="ltr">{money(cm.line.amount)}</bdi>{riyalSign}</> },
    { label: "المُسلَّم", value: <><bdi dir="ltr">{money(cm.line.paid)}</bdi>{riyalSign}</> },
    { label: "الرصيد المحفوظ", value: cm.line.official ? <><bdi dir="ltr">{money(cm.line.balance)}</bdi>{riyalSign}</> : <span className="text-muted-foreground">—</span> },
  ] : [];
  const commissionSection = isContract && canAgents && (
    <section className={dashboard ? sectionCard : card} aria-labelledby="cm-h">
      <div className="flex items-center justify-between gap-3">
        <h2 id="cm-h" className="text-lg font-bold">المندوب والعمولة{internal}</h2>
        {canAgentsManage && (
          <div className="flex shrink-0 items-center gap-2">
            {cm && <CommissionAdjustmentModal rootId={rootId} current={cm.line.amount} />}
            <CommissionEditDialog rootId={rootId} agents={agents} currentAgentId={cm?.agent.id ?? ""} currentPercent={cm?.line.percent ?? null} currentFixed={cm?.line.fixedAmount ?? null} base={cm?.line.base ?? subtotal} />
          </div>
        )}
      </div>
      {cm ? (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <a href={`/agents/${cm.agent.id}`} className="text-base font-semibold text-primary hover:underline">{cm.agent.name}</a>
            <CommissionBadge state={cm.line.state} />
            {cm.line.contractState === "cancelled" && <ContractStateBadge state="cancelled" />}
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-6 md:grid-cols-3 lg:grid-cols-5">
            {commissionStats.map((x) => (
              <div key={x.label} className="flex flex-col">
                <dt className="mb-1 text-sm text-muted-foreground">{x.label}</dt>
                <dd className="text-lg font-bold tabular-nums">{x.value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 space-y-3">
            <AdjustmentList items={adjustments} canManage={canAgentsManage} />
            {!cm.line.official ? (
              <p className="rounded-xl bg-secondary/60 px-3.5 py-2.5 text-sm text-foreground">العمولة متوقعة. يُسجَّل التسليم بعد اعتماد العقد.</p>
            ) : (
              <>
                <PaymentList payments={cm.payments} />
                {canAgentsManage && cm.line.balance > 0.004 && <PaymentForm rootId={rootId} balance={cm.line.balance} today={todayRiyadh()} />}
              </>
            )}
          </div>
        </>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">لا مندوب لهذا العقد. عيّن مندوباً إن جاء العقد عن طريقه.</p>
      )}
    </section>
  );

  const linkedSection = isContract && (
          <section className={`${dashboard ? sectionCard : card} space-y-3`} aria-labelledby="lq-h">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="lq-h" className="text-lg font-bold">عروض الأسعار المرتبطة ({linked.length})</h2>
              {can(me, "quotes.create") && <a className="press-feedback inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-primary/10 px-4 py-3 text-sm font-medium text-primary hover:bg-primary/15 sm:w-auto sm:rounded-full sm:py-0 sm:font-semibold" href={`/documents/new?type=quote&contract=${id}`}>عرض سعر جديد لهذا العقد</a>}
            </div>
            {linked.length === 0 ? (
              <p className="text-sm text-muted-foreground">لا توجد عروض مرتبطة. أنشئ عرض سعر لنفس العميل وسيُربط بهذا العقد تلقائياً.</p>
            ) : (
              <ul className={dashboard ? "divide-y divide-black/5 rounded-2xl bg-secondary/40 px-4" : "divide-y divide-border/50"}>
                {linked.map((q) => (
                  <li key={q.rootId} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                    <a href={`/documents/${q.docId}`} className={`${btn.link} tabular-nums`} dir="ltr">{q.serial ?? "مسودة"}</a>
                    <QuoteStatusBadge status={q.status} />
                    <QuotePaymentBadge status={q.payment} />
                    <span className="text-muted-foreground">{slashDate(q.date)}</span>
                    <span className="ms-auto tabular-nums" dir="ltr"><b>{money(q.total)}</b> <span className="text-xs text-muted-foreground">⃁ شامل الضريبة</span></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
  );

  // التكاليف الخارجية (موردون ومتعاونون) لمن يرى التكلفة
  const canCosts = isContract && canCost;
  const [xTransactions, xContacts, xTickets] = canCosts ? await Promise.all([contractTransactions(rootId), listExternalContacts(false), contractTicketOptions(rootId)]) : [[], [], []];
  // السجل المالي (المطالبات والتحصيلات) لمن يدير السداد
  const ledger = isContract && canPay ? await contractLedger(rootId) : null;
  // تحويل المطالبة إلى شخص، و«استلمها شخص» عند التحصيل: لمن يسجّل حركات الحسابات الجارية
  const accountsCtx = ledger && can(me, "accounts.create") ? {
    parties: (await partyOptions()).map((p) => ({ id: p.id, name: p.name })),
    clientPartyId: data.client.id ? ((await db.query(`select party_id from clients where id = $1`, [data.client.id])).rows[0]?.party_id ?? null) as string | null : null,
  } : null;
  const ledgerSection = ledger && <FinancialLedgerPanel rootId={rootId} ledger={ledger} today={todayRiyadh()} canManage={canPay} canEdit={can(me, "payments.edit")} canDelete={can(me, "payments.delete")} accounts={accountsCtx} />;
  const costsSection = canCosts && (
    <ExternalCosts rootId={rootId} transactions={xTransactions} contacts={xContacts.map((c) => ({ id: c.id, name: c.name, kind: c.kind }))} today={todayRiyadh()} tickets={xTickets}
      className={dashboard ? sectionCard : card} />
  );

  // مطالبات عرض السعر (لصفحة العرض، لمن يدير السداد)
  const quoteInvoices = isQuote && canPay ? await quoteClaims(rootId) : null;

  // مصاعد العقد (ترحيل 059): من يكمل بيانات المصاعد البديلة، وبطاقة الاختيار لمسودة العقد قبل اعتمادها
  const canFillElevators = canEdit || can(me, "clients.manage") || can(me, "visits.manage");
  const draftElevators = isContract && data.status === "draft" && canEdit ? await (async () => {
    const [linked, options] = await Promise.all([contractElevators(rootId), clientElevatorsByBuilding(data.client.id ?? "")]);
    if (!linked.length && !options.some((b) => b.elevators.length)) return null;
    return (
      <ContractBuildings rootId={rootId} linked={linked} options={options} canEdit canEditNotes={false} canDisclaim={false}
        className="rounded-2xl border border-slate-200 bg-white p-6" state={tracking?.state ?? "active"}
        specs={{ type: data.meta.elevatorType ?? "", stops: data.meta.stops ?? "", capacity: data.meta.capacity ?? "", floors: data.meta.attachments?.floors ?? "", doorType: data.meta.doorType ?? "", doorSize: data.meta.doorSize ?? "" }}
        declared={{ count: data.meta.elevatorsCount ?? 0, location: data.projectLocation?.trim() ?? "" }} canFill={canFillElevators} />
    );
  })() : null;

  // أدوات الرصيد (ترحيل 058): «تسجيل تحصيل المتبقي»، و«المسدَّد خارج النظام» لمن يملك صلاحيته
  const canOpening = can(me, "payments.opening");
  const balanceTools = (kind: "contract" | "quote", b: Balance | null) => b && (canPay || canOpening) && (
    <div className="space-y-3">
      {canPay && b.outstanding > 0.004 && (kind === "quote" || tracking?.state !== "cancelled") && (
        <SettleRemainingButton kind={kind} rootId={rootId} outstanding={b.outstanding} className={btn.secondary} />
      )}
      {canOpening && (
        <details className="rounded-2xl bg-secondary/20 px-4 py-3 ring-1 ring-black/5">
          <summary className="cursor-pointer text-sm font-semibold text-primary">المسدَّد خارج النظام{b.openingPaid > 0 && <> (<bdi dir="ltr" className="tabular-nums">{money(b.openingPaid)}</bdi> ⃁)</>}{internal}</summary>
          <div className="mt-4"><OpeningPaidEditor kind={kind} rootId={rootId} balance={b} /></div>
        </details>
      )}
    </div>
  );
  // خطابات إخلاء المسؤولية المحفوظة (أرشيف العقد)
  const disclaimers = isContract ? await listDisclaimers(rootId) : [];
  const filesCard = (
    <DocumentFilesCard canExport={canExport} id={id} docType={data.docType} status={data.status} attachments={atts.map((k) => ({ key: k, label: PART_LABEL[k] }))} disclaimers={disclaimers}
      // خطابات المطالبات المالية (السجل المالي يُحمَّل لمن يدير السداد فقط)
      claims={(ledger?.invoices ?? quoteInvoices)?.map((i) => ({ id: i.id, label: claimLabel(i.number, i.issuedAt), hint: `${money(i.amount)} ⃁${i.dueDate ? ` · تستحق ${i.dueDate.replaceAll("-", "/")}` : ""}` }))}
      agentName={shareAgent} agents={shareAgents} internalPdf={isQuote && canCost} />
  );
  // تعديل سريع بتأكيد كلمة المرور (الاسم الداخلي والحالة): للعقد الحالي لا القديم، ولمن يملك الصلاحية فقط (الخادم يتحقق أيضاً)
  const quickEdit = isContract && data.status !== "superseded";
  const quickName = quickEdit && canEdit, quickState = quickEdit && canCancel;
  // منشئ الوثيقة: الحساب الذي أنشأ أول نسخة (المراجعات تحتفظ به). يظهر داخل النظام فقط
  const creatorRow = (await db.query(
    `select coalesce(nullif(u.display_name, ''), u.username) as name, to_char(d.created_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') as at
       from documents d join users u on u.id = d.created_by where d.id = $1`, [rootId])).rows[0] as { name: string; at: string } | undefined;
  const headerProps = {
    creator: creatorRow ?? null,
    id, rootId, docType: data.docType, status: data.status, serial: data.serialNumber, internalName: data.internalName, internalNamePrinted: !!data.meta.showBuildingName,
    internalNameAction: quickName ? <InternalNameQuickEdit rootId={rootId} name={data.internalName ?? ""} /> : undefined,
    backHref: isContract ? "/contracts" : "/quotes", backLabel: isContract ? "العقود" : "عروض الأسعار",
    canEdit, canCreate, canExport, pendingId: data.status === "confirmed" ? pending?.id : undefined, revisions: revs.length,
    internalPdf: isQuote && canCost && data.status !== "draft",
    cancel: isContract && canCancel && data.status !== "draft" && tracking ? { cancelled: tracking.state === "cancelled" } : undefined,
    del: (isContract ? canDelete : canDeleteQuote) ? { serial: current?.serialNumber ?? data.serialNumber } : undefined,
    renewedDocId: renewal.renewedBy?.docId,
  } as const;
  const archiveBanners = (
    <>
      {data.status === "superseded" && current && (
        <p role="status" className="rounded-2xl bg-secondary px-4 py-3 text-sm">
          هذه نسخة قديمة محفوظة في الأرشيف. النسخة الحالية: <a href={`/documents/${current.id}`} className={btn.link} dir="ltr">{current.serialNumber}</a>
        </p>
      )}
      {/* سلسلة التجديد */}
      {(renewal.renews || renewal.renewedBy) && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-teal-50 px-4 py-3 text-sm text-teal-950">
          <RefreshCw aria-hidden="true" className="size-4 shrink-0" />
          {renewal.renews && <span>تجديد للعقد <a href={`/documents/${renewal.renews.docId}`} className={btn.link} dir="ltr">{renewal.renews.serial ?? "مسودة"}</a></span>}
          {renewal.renewedBy && <span>{renewal.renewedBy.draft ? "قيد التجديد بمسودة" : "جُدِّد بالعقد"} <a href={`/documents/${renewal.renewedBy.docId}`} className={btn.link} dir="ltr">{renewal.renewedBy.serial ?? "مسودة"}</a></span>}
        </p>
      )}
      {data.status === "confirmed" && pending && (
        <p role="status" className="rounded-2xl bg-indigo-50 px-4 py-3 text-sm text-indigo-950">
          توجد مراجعة قيد التحرير لهذه الوثيقة. <a href={`/documents/${pending.id}/edit`} className={btn.link}>متابعة المراجعة {pending.revision}</a>
        </p>
      )}
    </>
  );

  if (dashboard && tracking) {
    const m = data.meta;
    const agentName = canAgents ? cm?.agent.name ?? "" : "";
    const [tickets, linkedElevators, elevatorOptions, elevatorReviews, latestCount] = await Promise.all([
      can(me, "tickets.view") ? clientTickets(data.client.id ?? "", data.client.name) : null,
      contractElevators(rootId), clientElevatorsByBuilding(data.client.id ?? ""),
      openElevatorReviews(rootId), latestElevatorsCount(rootId),
    ]);
    const showVisits = can(me, "visits.view") && !noVisits;
    const heroMeta = (
      <>
        {data.status === "superseded" && dot("bg-slate-400", "نسخة قديمة")}
        <span className="inline-flex items-center">
          {dot(tracking.state === "active" ? "bg-green-500" : tracking.state === "pending" ? "bg-amber-500" : "bg-red-500", STATE_LABEL[tracking.state])}
          {quickState && <StateQuickEdit rootId={rootId} state={tracking.state} />}
        </span>
        {tracking.state !== "cancelled" && dot(tracking.paymentStatus === "paid" ? "bg-green-500" : tracking.paymentStatus === "partial" ? "bg-amber-500" : "bg-red-500", PAYMENT_LABEL[tracking.paymentStatus])}
        {tracking.state !== "cancelled" && data.status === "confirmed" && (tracking.cdFiledAt ? dot("bg-green-500", "المعاملة: مرفوعة") : dot("bg-amber-500", "المعاملة: لم يتم الرفع"))}
        {noVisitsBadge}
        {lockNote}
      </>
    );
    const facts: { label: string; value: React.ReactNode }[] = [
      // يلتف عند الشرطات (ELEV-2026- ثم 0011 في العقود القديمة) لا وسط الرقم؛ والرقم القديم سطراً ثانياً خافتاً
      { label: "رقم العقد", value: <>
        <bdi dir="ltr" className="[overflow-wrap:anywhere]">{data.serialNumber}</bdi>
        {data.legacyContractNumber && <span className="mt-0.5 block text-sm font-normal text-muted-foreground">مرجع قديم: <bdi dir="ltr" className="tabular-nums">{data.legacyContractNumber}</bdi></span>}
      </> },
      { label: "القيمة قبل الضريبة", value: <><bdi dir="ltr">{money(subtotal)}</bdi> <span className="text-sm font-normal text-muted-foreground">⃁</span></> },
      // الشاشة الواسعة: سطر واحد باتجاه LTR (البداية يساراً). الجوال: الخانة أضيق من السطر، فسطران «من … / إلى …» بدل التفاف يترك الشرطة معلّقة
      { label: "مدة العقد", value: m.startDate ? <>
        <span className="sr-only">من {slashDate(m.startDate)} إلى {slashDate(m.endDate)}</span>
        <span aria-hidden="true" className="flex flex-col md:hidden">
          <span><span className="text-xs font-normal text-muted-foreground">من </span><bdi dir="ltr">{slashDate(m.startDate)}</bdi></span>
          <span><span className="text-xs font-normal text-muted-foreground">إلى </span><bdi dir="ltr">{slashDate(m.endDate)}</bdi></span>
        </span>
        <bdi aria-hidden="true" dir="ltr" className="hidden whitespace-nowrap md:inline">{slashDate(m.startDate)} - {slashDate(m.endDate)}</bdi>
      </> : "—" },
      ...(canAgents ? [{ label: "المندوب", value: agentName ? <a href={`/agents/${cm!.agent.id}`} className="hover:text-primary hover:underline">{agentName}</a> : <span className="text-muted-foreground">بلا مندوب</span> }] : []),
    ];

    // الموقع كما كُتب في العقد («الكائن في»)، وإلا عنوان العميل؛ يفتح رابط الخرائط المحفوظ (داخلي) وإلا بحثاً في خرائط Google
    const place = (data.projectLocation || data.client.address || "").trim();
    const mapsUrl = data.meta.googleMapsUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
    const location = place && (
      <a href={mapsUrl} target="_blank" rel="noreferrer"
        className="inline-flex items-center gap-1.5 rounded text-sm text-muted-foreground transition-colors hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
        <MapPin aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />{place}<span className="sr-only"> (يفتح في خرائط Google)</span>
      </a>
    );

    // تحت اسم العميل: رابط ملفه ثم الموقع في سطر واحد يلتف
    const heroLinks = (clientHref || location) && (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">{clientLink()}{location}</div>
    );

    return (
      <AppShell active="contracts">
        {/* لوحة العقد عرض حي: تتحدث بياناتها كل ثانية */}
        <AutoRefresh interval={1000} />
        <ShareProvider id={id} docType={data.docType}>
        <div className="mx-auto max-w-5xl space-y-6">
          {/* 1) خلاصة العقد */}
          <DocumentHeader {...headerProps} meta={heroMeta} hero={{ title: data.client.name, location: heroLinks }}>
            {/* شبكة 2×2 على الجوال (4 أعمدة على الواسعة)؛ كل قيمة داخل خانتها (min-w-0) فلا تتداخل */}
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-border/40 pt-4 md:mt-6 md:grid-cols-4 md:gap-6 md:pt-6">
              {facts.map((f) => (
                <div key={f.label} className="flex min-w-0 flex-col gap-1">
                  <dt className="text-xs text-muted-foreground md:text-sm md:font-medium">{f.label}</dt>
                  <dd className="min-w-0 text-sm font-semibold text-foreground tabular-nums md:text-lg">{f.value}</dd>
                </div>
              ))}
            </dl>
          </DocumentHeader>
          {archiveBanners}
          {cancelledBanner}

          {/* 2) المصاعد المشمولة: المصاعد المرتبطة بالعقد، بحالتها ومواصفاتها (قسم واحد) */}
          <ContractBuildings rootId={rootId} linked={linkedElevators} options={elevatorOptions} canEdit={canEdit}
            canEditNotes={canEdit || can(me, "clients.manage")} canDisclaim={canEdit || can(me, "visits.manage")}
            className="rounded-2xl border border-slate-200 bg-white p-6"
            state={tracking.state} specs={{ type: m.elevatorType ?? "", stops: m.stops ?? "", capacity: m.capacity ?? "", floors: m.attachments?.floors ?? "", doorType: m.doorType ?? "", doorSize: m.doorSize ?? "" }}
            declared={{ count: latestCount, location: data.projectLocation?.trim() ?? "" }}
            clientHref={clientHref} initialElevator={elevatorParam} canFill={canFillElevators}
            reviews={elevatorReviews.map((r) => ({ id: r.id, label: ELEVATOR_REVIEW_LABEL[r.kind], detail: r.detail }))} />

          {/* 3) العمليات: الزيارات والبلاغات والسداد */}
          <section aria-labelledby="ops-h" className={sectionCard}>
            <h2 id="ops-h" className="sr-only">العمليات</h2>
            <Tabs defaultValue={showVisits ? "visits" : "payments"}>
              <TabsList aria-label="العمليات">
                {showVisits && <TabsTrigger value="visits">الزيارات الدورية</TabsTrigger>}
                {tickets && <TabsTrigger value="tickets">البلاغات{tickets.length > 0 && <span className="tabular-nums text-muted-foreground">({tickets.length})</span>}</TabsTrigger>}
                <TabsTrigger value="payments">الدفعات المالية</TabsTrigger>
              </TabsList>
              {showVisits && <TabsContent value="visits" className="mt-5"><ContractVisits rootId={rootId} /></TabsContent>}
              {tickets && <TabsContent value="tickets" className="mt-5"><ContractTickets tickets={tickets} /></TabsContent>}
              <TabsContent value="payments" className="mt-5">
                <PaymentBreakdown tracking={tracking}>
                  {balanceTools("contract", tracking.balance)}
                  {(canPay || canCancel || canEdit) && (
                    <details className="rounded-2xl bg-secondary/20 px-4 py-3 ring-1 ring-black/5">
                      <summary className="cursor-pointer text-sm font-semibold text-primary">تحديث حالة العقد وخطة الدفعات والتذكير{internal}</summary>
                      <div className="mt-4"><TrackingEditor rootId={rootId} initial={tracking} canPay={canPay} canCancel={canCancel} canConfigure={canEdit} /></div>
                    </details>
                  )}
                </PaymentBreakdown>
              </TabsContent>
            </Tabs>
          </section>

          {cdPanel}
          {ledgerSection}
          {costsSection}
          {linkedSection}
          {filesCard}
          {/* العمولة بيانات مالية داخلية: ملخص في آخر الصفحة بعد بيانات العميل والحالة والملفات */}
          {commissionSection}
        </div>
        </ShareProvider>
      </AppShell>
    );
  }

  return (
    <AppShell active={isContract ? "contracts" : "quotes"}>
      <ShareProvider id={id} docType={data.docType}>
      <div className="mx-auto max-w-[900px] space-y-4">
        <DocumentHeader {...headerProps} meta={meta} />
        {archiveBanners}
        {/* مسودة العقد: المصاعد تُسجَّل وتُربط بعددها عند الاعتماد (lib/assets.ts reconcileContractElevators)، ويمكن اختيارها الآن */}
        {draftElevators}
        {isContract && data.status === "draft" && (
          <p className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
            <Building2 aria-hidden="true" className="size-4 shrink-0" strokeWidth={1.75} />سيتم تسجيل المبنى والمصاعد تلقائياً عند اعتماد العقد
          </p>
        )}

        {/* ---------- حالة عرض السعر وربطه بعقد (داخلية) ---------- */}
        {isQuote && qt && (
          <section className={`${card} space-y-3`} aria-labelledby="qt-h">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="qt-h" className="text-lg font-bold">حالة عرض السعر{internal}</h2>
              <QuoteStatusBadge status={qt.status} />
              <QuotePaymentBadge status={qt.payment} />
              {/* مطالبة مالية على العرض المعتمد (تُحفظ في السجل المالي، وعلى عقده المرتبط إن وُجد) */}
              {canPay && data.status === "confirmed" && <span className="ms-auto"><FinancialClaimButton from={{ type: "quote", rootId }} /></span>}
              {qt.statusChangedAt && qt.status !== "prepared" && <span className="text-xs text-muted-foreground">منذ {fmtDateTime(qt.statusChangedAt)}</span>}
            </div>
            {/* العرض المعمَّد: متابعة تنفيذ بنوده (الحالة والنسبة وزيارات التركيب) */}
            {data.status === "confirmed" && (qt.status === "approved" || qt.status === "executed") && (
              <a href={`/executions/${rootId}`} className="press-feedback inline-flex min-h-11 items-center gap-2 rounded-full bg-[#344e41] px-5 text-sm font-semibold text-white hover:bg-[#2b4035] focus-visible:ring-2 focus-visible:ring-[#344e41]/40 focus-visible:ring-offset-2 outline-none">
                متابعة التنفيذ<span aria-hidden="true">←</span>
              </a>
            )}
            {qt.note && <p className="rounded-xl bg-secondary/60 px-3.5 py-2.5 text-sm"><b>ملاحظة:</b> {qt.note}</p>}
            {linkedContract && (
              <p className="text-sm">
                <span className="text-muted-foreground">مرتبط بالعقد: </span>
                <a href={`/documents/${linkedContract.docId}`} className={btn.link} dir="ltr">{linkedContract.serial ?? "عقد (مسودة)"}</a>
                <span className="text-muted-foreground"> · {linkedContract.clientName}</span>
              </p>
            )}
            {qt.balance && canPay && (
              <p className="text-sm text-muted-foreground">
                المستحق <bdi dir="ltr" className="tabular-nums">{money(qt.balance.billable)}</bdi> ⃁ · المسدَّد <bdi dir="ltr" className="tabular-nums">{money(qt.balance.settled)}</bdi> ⃁
                {qt.balance.credit > 0 ? <> · رصيد دائن <bdi dir="ltr" className="tabular-nums">{money(qt.balance.credit)}</bdi> ⃁</>
                  : <> · المتبقي <bdi dir="ltr" className="tabular-nums">{money(qt.balance.outstanding)}</bdi> ⃁</>}
              </p>
            )}
            {balanceTools("quote", qt.balance)}
            {canTrackQuote && <QuoteTrackingEditor rootId={rootId} initial={qt} contracts={qContracts} />}
          </section>
        )}

        {/* ---------- حالة العقد والسداد (داخلية، تتغير بعد الاعتماد) ---------- */}
        {isContract && tracking && (
          <section className={`${card} space-y-4`} aria-labelledby="tr-h">
            <h2 id="tr-h" className="text-lg font-bold">حالة العقد والسداد{internal}</h2>
            {/* التنبيه الوحيد لعدم السداد في الصفحة: للعلم فقط، لا يمنع أي إجراء */}
            {unpaidBanner}
            {cancelledBanner}
            <TrackingEditor rootId={rootId} initial={tracking} canPay={canPay} canCancel={canCancel} canConfigure={canEdit} />
          </section>
        )}

        {filesCard}
        {isContract && can(me, "visits.view") && !noVisits && (
          <section className={`${card} space-y-3`} aria-labelledby="cv-h">
            <h2 id="cv-h" className="text-lg font-bold">الزيارات الدورية الشهرية</h2>
            <ContractVisits rootId={rootId} />
          </section>
        )}
        {ledgerSection}
        {costsSection}
        {linkedSection}
        {commissionSection}

        {/* ---------- عارض الوثيقة: مفتاح مقسّم لأجزائها فوق الحاوية ---------- */}
        <section aria-label="عرض الوثيقة" className="space-y-3 pt-2">
          {tabs.length > 1 && (
            <div className="overflow-x-auto pb-1">
              <nav aria-label={isQuote ? "نسخ عرض السعر" : "أجزاء الوثيقة"} className="inline-flex gap-0.5 rounded-lg bg-secondary/50 p-1 ring-1 ring-black/5">
                {tabs.map((t) => (
                  <a key={t.href} href={t.href} aria-current={t.active ? "page" : undefined} className={segment(t.active)}>{t.label}</a>
                ))}
              </nav>
            </div>
          )}
          {/* الصفحة تُلاءَم مع عرض الشاشة (جوال/تابلت/ديسكتوب) */}
          <div className="overflow-x-hidden rounded-2xl bg-secondary/70 p-1.5 ring-1 ring-black/5 sm:p-3">
            <FitToWidth><DocumentSheet data={view} mode="full" part={part} /></FitToWidth>
          </div>
        </section>
      </div>
      </ShareProvider>
    </AppShell>
  );
}
