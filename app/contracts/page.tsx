import type { Metadata } from "next";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { DocList } from "@/components/doc-list";
import { RenewalsQueue, type RenewalFilter } from "@/components/renewals-queue";
import { renewalQueue } from "@/lib/renewals";
import { RENEWAL_STAGES } from "@/lib/renewal-types";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { ELEVATOR_REVIEW_LABEL, openElevatorReviews } from "@/lib/assets";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "العقود" };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await pageGuard("contracts.view");
  // ما لم يُحسم تلقائياً عند توحيد مصاعد العقود (ترحيل 059): لمن يعدّل العقود فيختار المصاعد بالعدد الصحيح
  const reviews = can(me, "contracts.edit") ? (await openElevatorReviews()).filter((r) => r.kind !== "visit_history_positional") : [];
  const sp = await searchParams;
  const renewals = await renewalQueue();
  const filter = (["all", "declined", ...RENEWAL_STAGES] as RenewalFilter[]).find((x) => x === sp.renewals) ?? null;
  return (
    <AppShell active="contracts">
      {(renewals.some((r) => !r.declined) || filter) && <RenewalsQueue rows={renewals} filter={filter} canCreate={can(me, "contracts.create")} canEdit={can(me, "contracts.edit")} />}
      {reviews.length > 0 && (
        <section aria-labelledby="er-h" className="mx-auto mb-4 max-w-[1200px] rounded-2xl bg-amber-50 p-5 ring-1 ring-amber-200">
          <h2 id="er-h" className="text-base font-bold text-amber-900">عقود تحتاج اختيار مصاعدها ({reviews.length})</h2>
          <p className="mt-1 text-sm text-amber-900/80">عدد المصاعد في العقد لا يطابق المصاعد المرتبطة به، ولا يُعرف أيها المقصود. افتح العقد واضغط «اختيار المصاعد».</p>
          <ul className="mt-3 divide-y divide-amber-200/70 text-sm">
            {reviews.slice(0, 50).map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
                {r.docId ? <Link href={`/documents/${r.docId}`} className="font-semibold text-primary underline-offset-4 hover:underline" dir="ltr">{r.serial ?? "—"}</Link> : <span dir="ltr">{r.serial ?? "—"}</span>}
                <span>{r.clientName}</span>
                <span className="text-amber-900">{ELEVATOR_REVIEW_LABEL[r.kind]}</span>
                {r.typed != null && <span className="text-xs text-muted-foreground">العقد {r.typed} · المرتبط {r.linked ?? 0}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      <DocList type="contract" searchParams={sp} />
    </AppShell>
  );
}
