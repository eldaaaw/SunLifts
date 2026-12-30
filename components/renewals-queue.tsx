"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ellipsis, FileClock, Loader2, RefreshCw, RotateCcw, StickyNote, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { fieldClassName } from "./ui/field";
import { pmFetch } from "./pm-client";
import { useRenewContract } from "./renew-contract";
import { slashDate } from "@/lib/dates";
import { RENEWAL_STAGES, STAGE_LABEL, type RenewalAction, type RenewalRow, type RenewalStage } from "@/lib/renewal-types";

const TONE: Record<RenewalStage, string> = { overdue: "bg-red-100 text-red-700", "30": "bg-orange-100 text-orange-800", "60": "bg-amber-100 text-amber-800", "90": "bg-sky-100 text-sky-800" };
const days = (n: number) => (n === 1 ? "يوم" : n === 2 ? "يومين" : n <= 10 ? `${n} أيام` : `${n} يوماً`);
const left = (n: number) => (n < 0 ? `انتهى منذ ${days(-n)}` : n === 0 ? "ينتهي اليوم" : `ينتهي بعد ${days(n)}`);
export type RenewalFilter = RenewalStage | "all" | "declined";
const PREVIEW = 5, MAX = 200;

/** قائمة التجديد أعلى صفحة العقود. filter من الرابط (?renewals=)؛ بلا مرشح تظهر أقرب العقود وحدها */
export function RenewalsQueue({ rows, filter, canCreate, canEdit }: { rows: RenewalRow[]; filter: RenewalFilter | null; canCreate: boolean; canEdit: boolean }) {
  const router = useRouter();
  const renew = useRenewContract();
  const [note, setNote] = useState<{ row: RenewalRow; action: "note" | "decline" } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const open = rows.filter((r) => !r.declined), declined = rows.filter((r) => r.declined);
  const matching = filter === "declined" ? declined : filter && filter !== "all" ? open.filter((r) => r.stage === filter) : open;
  const shown = matching.slice(0, filter ? MAX : PREVIEW);
  const chips: [RenewalFilter, string, number][] = [["all", "الكل", open.length], ...RENEWAL_STAGES.map((s) => [s, STAGE_LABEL[s], open.filter((r) => r.stage === s).length] as [RenewalFilter, string, number]), ["declined", "لن تُجدَّد", declined.length]];
  async function reopen(r: RenewalRow) {
    setBusy(r.rootId);
    try { await pmFetch(`/api/contracts/${r.rootId}/renewal`, "POST", { action: "reopen" } satisfies RenewalAction); toast.success("عاد العقد إلى قائمة التجديد"); router.refresh(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  return (
    <section id="renewals" aria-labelledby="rn-h" className="mx-auto mb-4 max-w-[1200px] overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
      <div className="space-y-3 px-4 pt-4 pb-3 md:px-5">
        <h2 id="rn-h" className="text-lg font-bold">تجديد العقود</h2>
        <nav aria-label="تصفية التجديدات" className="flex flex-wrap gap-2">
          {chips.filter(([k, , n]) => n > 0 || k === filter || k === "all").map(([k, label, n]) => (
            <Link key={k} href={`/contracts?renewals=${k}`} scroll={false} aria-current={filter === k ? "true" : undefined}
              className={`press-feedback inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium ${filter === k ? "bg-primary text-primary-foreground" : "bg-secondary hover:bg-secondary/70"}`}>
              {label}<span className="tabular-nums opacity-70">{n}</span>
            </Link>
          ))}
        </nav>
      </div>
      {shown.length === 0 ? <p className="border-t border-border/40 px-5 py-6 text-center text-sm text-muted-foreground">لا عقود في هذه الفئة</p> : (
        <ul className="divide-y divide-border/40 border-t border-border/40">
          {shown.map((r) => (
            <li key={r.rootId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 md:px-5">
              <div className="min-w-0 flex-1 basis-60">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <Link href={`/documents/${r.docId}`} className="font-semibold hover:underline">{r.clientName}</Link>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${r.declined ? "bg-slate-100 text-slate-600" : TONE[r.stage]}`}>{r.declined ? "لن يُجدَّد" : left(r.daysLeft)}</span>
                </p>
                <p className="mt-0.5 text-sm text-muted-foreground"><bdi dir="ltr">{r.serial}</bdi> · نهايته <bdi dir="ltr" className="tabular-nums">{slashDate(r.endDate)}</bdi>{(r.internalName || r.location) && ` · ${r.internalName || r.location}`}</p>
                {r.lastNote && <p className="mt-0.5 line-clamp-2 text-sm">{r.lastNote}</p>}
              </div>
              <div className="flex items-center gap-1">
                {r.draftId ? <Button asChild variant="outline" className="min-h-11 rounded-full px-4"><Link href={`/documents/${r.draftId}`}><FileClock data-icon="inline-start" />فتح المسودة</Link></Button>
                  : canCreate && !r.declined && <Button className="min-h-11 rounded-full px-4" disabled={renew.busy !== null} onClick={() => void renew.start(r.docId)}>
                    {renew.busy === r.docId ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <RefreshCw data-icon="inline-start" />}تجديد</Button>}
                {canEdit && (
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <button type="button" aria-label={`متابعة تجديد ${r.serial}`} disabled={busy === r.rootId} className="press-feedback flex size-11 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary disabled:opacity-50"><Ellipsis className="size-5" /></button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuItem onSelect={() => setNote({ row: r, action: "note" })}><StickyNote />إضافة ملاحظة</DropdownMenuItem>
                      {r.declined ? <DropdownMenuItem onSelect={() => void reopen(r)}><RotateCcw />إعادة إلى قائمة التجديد</DropdownMenuItem>
                        : <DropdownMenuItem onSelect={() => setNote({ row: r, action: "decline" })}><XCircle />لن يُجدَّد</DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {matching.length > shown.length && (filter
        ? <p className="border-t border-border/40 px-5 py-3 text-sm text-muted-foreground">يظهر أول {MAX} عقد من {matching.length}.</p>
        : <Link href="/contracts?renewals=all" scroll={false} className="block border-t border-border/40 px-5 py-3 text-sm font-semibold text-primary hover:bg-secondary/40">عرض كل العقود ({matching.length})</Link>)}
      {renew.dialog}
      <Dialog open={note !== null} onOpenChange={(o) => { if (!o) setNote(null); }}>
        {note && <NoteForm key={note.row.rootId + note.action} {...note} onDone={(m) => { setNote(null); toast.success(m); router.refresh(); }} />}
      </Dialog>
    </section>
  );
}

function NoteForm({ row, action, onDone }: { row: RenewalRow; action: "note" | "decline"; onDone: (m: string) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const decline = action === "decline";
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await pmFetch(`/api/contracts/${row.rootId}/renewal`, "POST", { action, note: text } satisfies RenewalAction); onDone(decline ? "خرج العقد من قائمة التجديد" : "حُفظت الملاحظة"); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <DialogContent dir="rtl" closeDisabled={busy} className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{decline ? "العقد لن يُجدَّد" : "ملاحظة على التجديد"}</DialogTitle>
        <DialogDescription>{row.clientName} · <bdi dir="ltr">{row.serial}</bdi>{decline && ". تتوقف تذكيراته، ويمكن إعادته إلى القائمة في أي وقت."}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="contents">
        <DialogBody className="-mx-1 px-1">
          <label htmlFor="rn-note" className="mb-1.5 block text-sm font-semibold">{decline ? "السبب" : "الملاحظة"}</label>
          <textarea id="rn-note" required rows={3} maxLength={1000} className={`${fieldClassName} h-auto resize-y py-2.5`} value={text} onChange={(e) => setText(e.target.value)} />
          {err && <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
        </DialogBody>
        <DialogFooter><Button type="submit" size="lg" disabled={busy} className="w-full rounded-xl px-6 text-base font-bold sm:w-auto">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{decline ? "تأكيد" : "حفظ"}</Button></DialogFooter>
      </form>
    </DialogContent>
  );
}
