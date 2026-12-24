import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRevisions } from "@/lib/archive";
import { loadDocument } from "@/lib/documents";
import { diffRevisions, type Change } from "@/lib/diff";
import { money } from "@/lib/totals";
import { RevisionBadge, TypeChip, btn, fmtDateTime } from "@/components/archive-ui";
import { AppShell } from "@/components/app-shell";
import { docPerm, metadataUser, pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const MARK: Record<Change["type"], { sign: string; cls: string; sr: string }> = {
  added: { sign: "+", cls: "text-emerald-700", sr: "إضافة" },
  removed: { sign: "−", cls: "text-red-700", sr: "حذف" },
  modified: { sign: "~", cls: "text-amber-700", sr: "تعديل" },
  field: { sign: "~", cls: "text-amber-700", sr: "تعديل" },
};

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const me = await metadataUser();
  const d = me ? await loadDocument((await params).id).catch(() => null) : null;
  return { title: me && d && can(me, docPerm(d.docType, "view")) ? `سجل تعديلات ${d.serialNumber ?? "مسودة"}` : "سجل التعديلات" };
}
export default async function HistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await pageGuard();                     // الجلسة والإيقاف وكلمة المرور المؤقتة قبل أي استعلام
  const revs = await getRevisions(id);                      // الأحدث أولاً
  if (revs.length === 0) notFound();

  // نحمّل كل مراجعة كاملة لنقارنها بالتي قبلها
  const docs = await Promise.all(revs.map((r) => loadDocument(r.id)));
  const first = docs[docs.length - 1]!;
  await pageGuard(docPerm(first.docType, "view"));
  const baseSerial = revs.find((r) => r.serialNumber)?.serialNumber?.replace(/-R\d+$/, "") ?? "بلا رقم";

  return (
    <AppShell active={first.docType === "contract" ? "contracts" : "quotes"}><div className="mx-auto max-w-3xl space-y-5">
      <nav className="text-sm"><a href={first.docType === "contract" ? "/contracts" : "/quotes"} className={btn.link}>{first.docType === "contract" ? "العقود" : "عروض الأسعار"}</a></nav>
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tabular-nums" dir="ltr">{baseSerial}</h1>
          <TypeChip type={first.docType} />
        </div>
        <p className="mt-1 text-foreground">{docs[0]!.title} — {docs[0]!.client.name}</p>
        <p className="text-sm text-muted-foreground">سجل المراجعات: {revs.length} {revs.length === 1 ? "إصدار" : "إصدارات"}. الأحدث أولاً.</p>
      </header>

      <ol className="relative space-y-4 border-s-2 border-border ps-5">
        {revs.map((r, i) => {
          const prev = docs[i + 1];                         // المراجعة الأقدم منها
          const changes = prev && docs[i] ? diffRevisions(prev, docs[i]!) : [];
          return (
            <li key={r.id} className="relative">
              <span className={`absolute -start-[1.72rem] top-5 size-3 rounded-full ring-4 ring-background ${r.status === "confirmed" ? "bg-emerald-600" : r.status === "draft" ? "bg-amber-500" : "bg-muted-foreground"}`} aria-hidden />
              <article className="rounded-lg border border-border bg-card p-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h2 className="font-bold">المراجعة {r.revision}</h2>
                  <RevisionBadge status={r.status} />
                  <span className="tabular-nums text-sm text-muted-foreground" dir="ltr">{r.serialNumber ?? "لم تُعتمد بعد"}</span>
                </div>

                <dl className="mt-2 grid gap-x-6 gap-y-1 text-sm text-muted-foreground sm:grid-cols-2">
                  <div><dt className="inline">أُنشئت: </dt><dd className="inline">{fmtDateTime(r.createdAt)}</dd></div>
                  <div><dt className="inline">اعتُمدت: </dt><dd className="inline">{fmtDateTime(r.confirmedAt)}</dd></div>
                  {r.supersededAt && <div><dt className="inline">حلّت محلها نسخة أحدث: </dt><dd className="inline">{fmtDateTime(r.supersededAt)}</dd></div>}
                  <div><dt className="inline">القيمة: </dt><dd className="inline tabular-nums" dir="ltr">{money(r.total)}</dd> ⃁</div>
                </dl>

                {r.note && <p className="mt-3 rounded-md bg-secondary px-3 py-2 text-sm"><span className="font-semibold">سبب المراجعة: </span>{r.note}</p>}

                <div className="mt-3">
                  {!prev ? (
                    <p className="text-sm text-muted-foreground">الإصدار الأول للوثيقة.</p>
                  ) : changes.length === 0 ? (
                    <p className="text-sm text-muted-foreground">لا فرق في المحتوى عن المراجعة {r.revision - 1}.</p>
                  ) : (
                    <>
                      <h3 className="mb-1 text-sm font-semibold">التغييرات عن المراجعة {r.revision - 1} ({changes.length})</h3>
                      <ul className="space-y-1 text-sm">
                        {changes.map((c, k) => (
                          <li key={k} className="flex gap-2">
                            <span className={`w-4 shrink-0 text-center font-bold ${MARK[c.type].cls}`} aria-hidden>{MARK[c.type].sign}</span>
                            <span className="sr-only">{MARK[c.type].sr}: </span>
                            <span>
                              <span className="font-semibold">{c.label}</span>
                              {c.from !== undefined && (
                                <span className="text-foreground">{": "}<span className="text-muted-foreground line-through decoration-muted-foreground">{c.from}</span>{" ← "}<span className="font-semibold">{c.to}</span></span>
                              )}
                              {c.detail && <span className="text-muted-foreground"> — {c.detail}</span>}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-3">
                  {r.status === "draft" ? (
                    <a href={`/documents/${r.id}/edit`} className={btn.primary}>متابعة التعديل</a>
                  ) : (
                    <>
                      <a href={`/documents/${r.id}`} className={btn.secondary}>عرض</a>
                      <a href={`/api/documents/${r.id}/pdf?mode=full`} className={btn.link}>PDF رسمي</a>
                      <a href={`/api/documents/${r.id}/pdf?mode=clean`} className={btn.link}>محتوى فقط</a>
                    </>
                  )}
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </div></AppShell>
  );
}
