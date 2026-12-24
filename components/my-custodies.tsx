import { cn } from "cn";
import { Wallet } from "lucide-react";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { CUSTODY_STATUS, KIND, type Custody } from "@/lib/accounts-types";

/** عهد الموظف المفتوحة في «راتبي» (للقراءة): ما صُرف له، وما صفّاه، والمتبقي عليه قبل أن يُخصم من راتبه */
export function MyCustodies({ list }: { list: Custody[] }) {
  if (!list.length) return null;
  const total = list.reduce((t, c) => t + Math.max(0, c.remaining), 0);
  return (
    <section aria-labelledby="my-cu" className="rounded-3xl border border-amber-200 bg-amber-50/40 p-4 sm:p-5">
      <h2 id="my-cu" className="flex items-center gap-2 text-lg font-semibold text-amber-900"><Wallet aria-hidden="true" className="size-5" />عهدي المفتوحة</h2>
      <p className="mt-0.5 text-sm text-amber-800">عليك <bdi dir="ltr" className="font-bold tabular-nums">{money(total)}</bdi> ⃁ لم تُصفَّ بعد. صفّها بالفواتير أو أرجع المتبقي، وإلا قد يُخصم من راتبك.</p>
      <ul className="mt-3 space-y-2">
        {list.map((c) => (
          <li key={c.id} className="rounded-2xl bg-white p-3 ring-1 ring-amber-100">
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="font-semibold">عهدة رقم {c.number}</span>
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", CUSTODY_STATUS[c.status].tone)}>{CUSTODY_STATUS[c.status].label}</span>
              <span className="text-xs text-slate-500">{[c.purpose, `صُرفت ${slashDate(c.issuedOn)}`, c.dueOn ? `التصفية قبل ${slashDate(c.dueOn)}` : ""].filter(Boolean).join(" · ")}</span>
            </p>
            <p className="mt-1 text-sm">المصروف <bdi dir="ltr" className="tabular-nums">{money(c.issued)}</bdi> · المُصفّى <bdi dir="ltr" className="tabular-nums">{money(c.settled)}</bdi> ·
              <b> {c.remaining < 0 ? "لك" : "المتبقي"} <bdi dir="ltr" className="tabular-nums">{money(Math.abs(c.remaining))}</bdi></b></p>
            {c.entries.length > 1 && (
              <ul className="mt-1.5 space-y-0.5 text-xs text-slate-500">
                {c.entries.filter((e) => e.kind !== "custody_out").map((e) => (
                  <li key={e.id}>{slashDate(e.date)} · {KIND[e.kind].label}{e.supplier ? ` · ${e.supplier}` : ""} · <bdi dir="ltr" className="tabular-nums">{money(e.amount)}</bdi></li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
