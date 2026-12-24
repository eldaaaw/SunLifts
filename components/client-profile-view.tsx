import Link from "next/link";
import { ArrowUpDown, Ban, Building, ImageIcon, Paperclip, ChevronLeft, ChevronRight, ClipboardCheck, FileText, Hash, Mail, MapPin, NotebookPen, Phone, Receipt, UserRound } from "lucide-react";
import type { BlacklistFile, ClientDoc, ClientRow } from "@/lib/clients";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { INSPECTION_LABEL, type InspectionStatus } from "@/lib/inspection-types";
import type { QuoteStatus } from "@/lib/tracking-labels";
import { fmtDateTime } from "./archive-ui";
import { ClientActionsMenu } from "./clients-ui";
import { ContractNumber } from "./contract-number";

type Inspection = { id: string; serial: string; status: InspectionStatus; projectLocation: string; scheduledAt: string };

const STATE_BADGE: Record<ClientDoc["state"], [string, string]> = {
  official: ["معتمد", "bg-green-100 text-green-700"],
  revising: ["مراجعة قيد التحرير", "bg-amber-100 text-amber-800"],
  draft: ["مسودة", "bg-slate-100 text-slate-600"],
};
const TYPE: Record<ClientDoc["docType"], { label: string; group: string; Icon: typeof FileText; well: string }> = {
  contract: { label: "عقد صيانة", group: "العقود", Icon: FileText, well: "bg-sky-50 text-sky-600" },
  quote: { label: "عرض سعر", group: "عروض الأسعار", Icon: Receipt, well: "bg-violet-50 text-violet-600" },
};
// حالة تنفيذ العرض المعتمد بلغة العمل: الكهرماني جارٍ، والأخضر منتهٍ، والأحمر مرفوض
const EXECUTION: Record<QuoteStatus, { label: string; dot: string }> = {
  prepared: { label: "لم يُرسل بعد", dot: "bg-slate-400" },
  sent: { label: "بانتظار رد العميل", dot: "bg-sky-500" },
  approved: { label: "قيد التنفيذ", dot: "bg-amber-500" },
  executed: { label: "تم التنفيذ", dot: "bg-green-500" },
  rejected: { label: "مرفوض", dot: "bg-red-500" },
};
const INS_DOT: Record<InspectionStatus, string> = { scheduled: "bg-amber-500", done: "bg-blue-500", accepted: "bg-green-500", rejected: "bg-red-500" };

/** ترتيب الوثائق: العقود دائماً أولاً، ثم عروض الأسعار؛ وداخل كل نوع الأحدث أولاً */
export function sortClientDocs(docs: ClientDoc[]): ClientDoc[] {
  const rank = (d: ClientDoc) => (d.docType === "contract" ? 0 : 1);
  return [...docs].sort((a, b) => rank(a) - rank(b) || b.issueDate.localeCompare(a.issueDate));
}

/** ملف العميل: بيانات للقراءة (التعديل والدمج في قائمة «المزيد»)، ثم وثائقه ومعايناته */
export function ClientProfileView({ client, docs, blacklistFiles, inspections, others, manager, assets }: {
  client: ClientRow; docs: ClientDoc[]; blacklistFiles: BlacklistFile[]; inspections: Inspection[]; others: { id: string; name: string; phone: string }[]; manager: boolean;
  /** المباني والمصاعد (قسم «المباني والمصاعد») */
  assets?: React.ReactNode;
}) {
  const sorted = sortClientDocs(docs);
  const details: { label: string; Icon: typeof Phone; value: React.ReactNode }[] = [
    { label: "الجوال", Icon: Phone, value: client.phone ? <a href={`tel:${client.phone.replace(/[^\d+]/g, "")}`} className="text-primary hover:underline"><bdi dir="ltr" className="tabular-nums">{client.phone}</bdi></a> : null },
    { label: "البريد", Icon: Mail, value: client.email ? <a href={`mailto:${client.email}`} className="text-primary hover:underline"><bdi dir="ltr">{client.email}</bdi></a> : null },
    { label: "الشخص المسؤول", Icon: UserRound, value: client.contactPerson || null },
    { label: "العنوان", Icon: MapPin, value: client.address || null },
  ];
  const stats = [
    { label: "المباني", value: client.buildings, Icon: Building },
    { label: "المصاعد", value: client.elevators, Icon: ArrowUpDown },
    { label: "العقود", value: client.contracts, Icon: FileText },
    { label: "العروض", value: client.quotes, Icon: Receipt },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/clients" className="-ms-1 inline-flex min-h-9 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline">
        <ChevronRight aria-hidden="true" className="size-4" />العملاء
      </Link>

      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-3xl font-bold leading-tight">{client.name}</h1>
          {client.duplicate && <p className="mt-2 inline-flex rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">قد يكون مكرراً: استخدم «دمج العميل» من قائمة المزيد</p>}
        </div>
        <ClientActionsMenu client={client} others={others} docsCount={docs.length} manager={manager} />
      </header>

      {client.blacklisted && (
        <div role="status" className="flex items-start gap-3 rounded-2xl bg-red-50 px-4 py-3.5 text-red-900 ring-1 ring-red-200/70">
          <Ban aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-red-600" />
          <div className="min-w-0 flex-1 text-sm leading-6">
            <p className="font-bold">العميل في القائمة السوداء</p>
            <p>لا تُنشأ له عقود ولا عروض أسعار جديدة. حظره {client.blacklisted.by || "مدير"} في {fmtDateTime(client.blacklisted.at)}.</p>
            {client.blacklisted.reason && (
              <p className="mt-2 whitespace-pre-wrap rounded-xl bg-white/70 px-3 py-2 text-red-950"><span className="font-semibold">السبب: </span>{client.blacklisted.reason}</p>
            )}
            {blacklistFiles.length > 0 && (
              <ul aria-label="مستندات الحظر" className="mt-2 flex flex-wrap gap-2">
                {blacklistFiles.map((f) => (
                  <li key={f.id}>
                    <a href={`/api/clients/blacklist-files/${f.id}`} target="_blank" rel="noreferrer"
                      className="inline-flex max-w-56 items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-red-900 ring-1 ring-red-200 hover:bg-red-100">
                      {f.mime === "application/pdf" ? <Paperclip aria-hidden="true" className="size-3.5 shrink-0" /> : <ImageIcon aria-hidden="true" className="size-3.5 shrink-0" />}
                      <span className="truncate" dir="auto">{f.name}</span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* بطاقة الملف: بيانات للقراءة ثم أرقام الأصول والنشاط */}
      <section aria-label="بيانات العميل" className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
        <dl className="grid divide-y divide-border/50 sm:grid-cols-2 sm:divide-y-0">
          {details.map((d, i) => (
            <div key={d.label} className={`flex min-h-14 items-center gap-3 px-5 py-3 ${i >= 2 ? "sm:border-t sm:border-border/50" : ""}`}>
              <d.Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <dt className="sr-only">{d.label}</dt>
              <dd className="min-w-0 flex-1 text-start">
                <span className="block text-xs text-muted-foreground" aria-hidden="true">{d.label}</span>
                <span className="block truncate">{d.value ?? <span className="text-muted-foreground/70">غير مسجل</span>}</span>
              </dd>
            </div>
          ))}
          {client.vatNumber && (
            <div className="flex min-h-14 items-center gap-3 px-5 py-3 sm:col-span-2 sm:border-t sm:border-border/50">
              <Hash aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <dt className="sr-only">الرقم الضريبي</dt>
              <dd className="min-w-0 flex-1 text-start"><span className="block text-xs text-muted-foreground" aria-hidden="true">الرقم الضريبي</span><bdi dir="ltr" className="tabular-nums">{client.vatNumber}</bdi></dd>
            </div>
          )}
        </dl>
        <dl className="grid grid-cols-2 gap-px border-t border-border/50 bg-border/50 sm:grid-cols-4">
          {stats.map((s, i) => (
            <div key={s.label} className={`flex items-center gap-3 px-5 py-4 ${i < 2 ? "bg-sky-50/60" : "bg-white"}`}>
              <span aria-hidden="true" className={`flex size-9 shrink-0 items-center justify-center rounded-full ${i < 2 ? "bg-sky-100 text-sky-700" : "bg-secondary text-muted-foreground"}`}><s.Icon className="size-4" /></span>
              <div>
                <dt className="text-xs text-muted-foreground">{s.label}</dt>
                <dd className="text-xl font-bold tabular-nums">{s.value}</dd>
              </div>
            </div>
          ))}
        </dl>
      </section>

      {client.notes && (
        <section aria-labelledby="notes-h" className="rounded-3xl bg-white px-5 py-4 shadow-sm ring-1 ring-black/5">
          <h2 id="notes-h" className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><NotebookPen aria-hidden="true" className="size-4" />ملاحظات داخلية</h2>
          <p className="mt-2 whitespace-pre-wrap text-[15px] leading-7">{client.notes}</p>
        </section>
      )}

      {assets}

      <section aria-labelledby="docs-h" className="space-y-2">
        <h2 id="docs-h" className="px-1 text-sm font-medium text-muted-foreground">وثائق العميل ({docs.length})</h2>
        {sorted.length === 0 ? (
          <div className="flex flex-col items-center rounded-3xl bg-white px-4 py-10 text-center shadow-sm ring-1 ring-black/5">
            <FileText aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
            <p className="mt-3 font-semibold">لا توجد وثائق لهذا العميل</p>
          </div>
        ) : (
          <ul className="divide-y divide-border/40 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
            {sorted.map((d, i) => {
              const t = TYPE[d.docType];
              const [stateLabel, stateTone] = STATE_BADGE[d.state];
              const groupStart = i === 0 || sorted[i - 1].docType !== d.docType;
              return (
                <li key={d.id}>
                  {groupStart && <p className="bg-secondary/40 px-5 py-1.5 text-xs font-semibold text-muted-foreground">{t.group}</p>}
                  <div className="relative flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/50 has-[a:focus-visible]:bg-muted/50">
                    <span aria-hidden="true" className={`hidden size-10 shrink-0 items-center justify-center rounded-xl sm:flex ${t.well}`}><t.Icon className="size-5" /></span>
                    <div className="min-w-0 flex-1">
                      <a href={`/documents/${d.id}`} className="block truncate font-semibold text-primary outline-none after:absolute after:inset-0 after:content-['']">
                        <ContractNumber serial={d.serial} legacy={d.legacy} className="whitespace-nowrap" />
                      </a>
                      {d.internalName && <p className="truncate text-sm font-semibold text-foreground">{d.internalName}</p>}
                      {/* كل معلومة لا تنكسر، فيلتف السطر بينها لا داخلها */}
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground [&>*]:whitespace-nowrap">
                        <span>{t.label}</span>
                        <bdi dir="ltr" className="tabular-nums">{slashDate(d.issueDate)}</bdi>
                        {d.title && <span className="hidden max-w-full truncate sm:inline">{d.title}</span>}
                      </p>
                    </div>
                    <div className="shrink-0 text-end">
                      <p className="font-semibold"><bdi dir="ltr" className="tabular-nums">{money(d.total)}</bdi> <span className="text-xs font-normal text-muted-foreground">⃁</span></p>
                      <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${stateTone}`}>{stateLabel}</span>
                      {d.execution && (
                        <p className="mt-1 flex items-center justify-end gap-1.5 text-xs text-muted-foreground">
                          <span aria-hidden="true" className={`size-1.5 rounded-full ${EXECUTION[d.execution].dot}`} />
                          <span className="sr-only">حالة التنفيذ: </span>{EXECUTION[d.execution].label}
                        </p>
                      )}
                    </div>
                    <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/60" />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {inspections.length > 0 && (
        <section aria-labelledby="ins-h" className="space-y-2">
          <h2 id="ins-h" className="px-1 text-sm font-medium text-muted-foreground">معاينات المواقع ({inspections.length})</h2>
          <ul className="divide-y divide-border/40 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
            {inspections.map((x) => (
              <li key={x.id} className="relative flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/50 has-[a:focus-visible]:bg-muted/50">
                <span aria-hidden="true" className="hidden size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 sm:flex"><ClipboardCheck className="size-5" /></span>
                <div className="min-w-0 flex-1">
                  <a href={`/inspections/${x.id}`} className="block truncate font-semibold text-primary outline-none after:absolute after:inset-0 after:content-['']"><bdi dir="ltr" className="tabular-nums">{x.serial}</bdi></a>
                  <p className="mt-0.5 truncate text-sm text-muted-foreground">{x.projectLocation || "بدون موقع"}{x.scheduledAt && <> · <bdi dir="ltr" className="tabular-nums">{slashDate(x.scheduledAt.slice(0, 10))}</bdi></>}</p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground"><span aria-hidden="true" className={`size-2 rounded-full ${INS_DOT[x.status]}`} />{INSPECTION_LABEL[x.status]}</span>
                <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/60" />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
