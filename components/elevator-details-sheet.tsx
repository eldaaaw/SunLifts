"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Loader2 } from "lucide-react";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { money } from "@/lib/totals";
import { slashDate } from "@/lib/dates";
import { VISIT_LABEL } from "@/lib/visit-types";
import { PRIORITY_LABEL, TICKET_LABEL } from "@/lib/tickets";
import { QUOTE_LABEL } from "@/lib/tracking-labels";
import type { ElevatorDetails } from "@/lib/elevator-details";

/** مواصفات العقد التي لا تُسجَّل في سجل المصعد (وتكمل ما يخلو منه) */
export type SheetSpecs = { type: string; stops: string; capacity: string; floors: string; doorType: string; doorSize: string };

const row = "flex items-center justify-between gap-3 py-3";
const list = "divide-y divide-border rounded-2xl border border-border bg-white px-4";
const empty = (text: string) => <p className="rounded-2xl border border-border px-4 py-8 text-center text-sm text-muted-foreground">{text}</p>;
const VISIT_DOT: Record<string, string> = { scheduled: "bg-slate-300", completed_clear: "bg-green-500", completed_notes: "bg-amber-500", not_completed: "bg-red-500" };

/**
 * نافذة المصعد (من بطاقته في صفحة العقد): البيانات والملاحظات، والزيارات بنتيجة هذا المصعد، وبلاغاته، وعروض أسعارها.
 * تُجلب عند الفتح؛ التبويب الذي لا يملك المستخدم صلاحيته لا يظهر. الملاحظات تُحفظ تلقائياً بعد التوقف عن الكتابة.
 */
export function ElevatorDetailsSheet({ open, onOpenChange, elevatorId, serial, rootId, status, specs, canEditNotes }: {
  open: boolean; onOpenChange: (open: boolean) => void; elevatorId: string; serial: string; rootId: string;
  status: { dot: string; label: string }; specs: SheetSpecs; canEditNotes: boolean;
}) {
  const [data, setData] = useState<ElevatorDetails | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // نسخة جديدة لكل مصعد (key في الأب)، فالحالة تبدأ فارغة ولا حاجة لتصفيرها هنا
    let live = true;
    fetch(`/api/elevators/${elevatorId}/details?contract=${rootId}`)
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error ?? "تعذّر التحميل"); return j as ElevatorDetails; })
      .then((d) => { if (live) setData(d); }, (x) => { if (live) setErr((x as Error).message); });
    return () => { live = false; };
  }, [open, elevatorId, rootId]);

  const specRows: [string, string][] = data ? [
    ["المبنى", data.buildingName],
    ["النوع", data.type || specs.type],
    ["عدد الوقفات", specs.stops],
    ["الحمولة", specs.capacity],
    ["الأدوار", data.floors ? String(data.floors) : specs.floors],
    ["نوع الباب", specs.doorType],
    ["حجم الباب", specs.doorSize],
  ] : [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="bg-white md:w-[440px]">
        <SheetHeader>
          {/* كالبطاقة: الرقم التسلسلي هو العنوان */}
          <SheetTitle><bdi dir="ltr" className="font-mono">{serial}</bdi></SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${status.dot}`} />{status.label}</span>
            {data?.buildingName && <span>{data.buildingName}</span>}
          </SheetDescription>
        </SheetHeader>
        <SheetBody>
          {err ? empty(err) : !data ? (
            <div className="flex justify-center py-12" role="status" aria-label="جارٍ التحميل"><Loader2 aria-hidden="true" className="size-5 animate-spin text-muted-foreground motion-reduce:animate-none" /></div>
          ) : (
            <Tabs defaultValue="details" dir="rtl">
              <TabsList aria-label="تفاصيل المصعد" className="w-full">
                <TabsTrigger value="details" className="flex-1">البيانات</TabsTrigger>
                {data.visits && <TabsTrigger value="visits" className="flex-1">الزيارات</TabsTrigger>}
                {data.tickets && <TabsTrigger value="tickets" className="flex-1">البلاغات</TabsTrigger>}
                {data.quotes && <TabsTrigger value="quotes" className="flex-1">عروض الأسعار</TabsTrigger>}
              </TabsList>

              <TabsContent value="details" className="mt-4 space-y-5">
                <dl className={list}>
                  {specRows.map(([label, value]) => (
                    <div key={label} className={row}>
                      <dt className="text-sm text-muted-foreground">{label}</dt>
                      <dd className="text-sm font-semibold text-foreground">{value?.trim() || "—"}</dd>
                    </div>
                  ))}
                </dl>
                <ElevatorNotes key={data.id} id={data.id} initial={data.notes} editable={canEditNotes} />
              </TabsContent>

              {data.visits && (
                <TabsContent value="visits" className="mt-4">
                  {data.visits.length === 0 ? empty("لا زيارات لهذا العقد بعد.") : (
                    <ol className={list}>
                      {data.visits.map((v) => (
                        <li key={v.id} className={row}>
                          <span className="flex min-w-0 items-center gap-2.5">
                            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${VISIT_DOT[v.status]}`} />
                            <span className="min-w-0">
                              <span className="block text-sm font-medium text-foreground">{VISIT_LABEL[v.status]}</span>
                              {v.issues !== null && <span className="block text-xs text-muted-foreground">{v.issues === 0 ? "هذا المصعد: سليم" : `هذا المصعد: ${v.issues} ملاحظة`}</span>}
                            </span>
                          </span>
                          <bdi dir="ltr" className="shrink-0 text-sm tabular-nums text-muted-foreground">{slashDate(v.date)}</bdi>
                        </li>
                      ))}
                    </ol>
                  )}
                </TabsContent>
              )}

              {data.tickets && (
                <TabsContent value="tickets" className="mt-4">
                  {data.tickets.length === 0 ? empty("لا بلاغات على هذا المصعد.") : (
                    <ul className={list}>
                      {data.tickets.map((t) => (
                        <li key={t.id}>
                          <a href="/tickets" className={`${row} -mx-4 px-4 transition-colors hover:bg-secondary/40`}>
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium text-foreground">{t.description}</span>
                              <span className="block text-xs text-muted-foreground">
                                <bdi dir="ltr" className="tabular-nums">#{t.number}</bdi> · {TICKET_LABEL[t.status]}{t.priority !== "normal" && <> · {PRIORITY_LABEL[t.priority]}</>}
                              </span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
                              <bdi dir="ltr" className="tabular-nums">{slashDate(t.createdAt.slice(0, 10))}</bdi><ChevronLeft aria-hidden="true" className="size-4" />
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </TabsContent>
              )}

              {data.quotes && (
                <TabsContent value="quotes" className="mt-4">
                  {data.quotes.length === 0 ? empty("لا عروض أسعار صادرة من بلاغات هذا المصعد.") : (
                    <ul className={list}>
                      {data.quotes.map((q) => (
                        <li key={q.docId}>
                          <a href={`/documents/${q.docId}`} className={`${row} -mx-4 px-4 transition-colors hover:bg-secondary/40`}>
                            <span className="min-w-0">
                              <bdi dir="ltr" className="block text-sm font-medium tabular-nums text-foreground">{q.serial ?? "مسودة"}</bdi>
                              <span className="block text-xs text-muted-foreground">{QUOTE_LABEL[q.status]} · من البلاغ <bdi dir="ltr" className="tabular-nums">#{q.ticketNumber}</bdi></span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-foreground">
                              <bdi dir="ltr" className="tabular-nums">{money(q.total)}</bdi><span className="text-xs font-normal text-muted-foreground">⃁</span>
                              <ChevronLeft aria-hidden="true" className="size-4 text-muted-foreground" />
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  )}
                </TabsContent>
              )}
            </Tabs>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

/** ملاحظات المصعد: حفظ تلقائي بعد ثانية من التوقف عن الكتابة وعند مغادرة الحقل، مع حالة خافتة بجوار العنوان */
function ElevatorNotes({ id, initial, editable }: { id: string; initial: string; editable: boolean }) {
  const [text, setText] = useState(initial);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const saved = useRef(initial);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(initial);

  async function save(value: string) {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    if (value === saved.current) return;
    setState("saving");
    try {
      // keepalive: الحفظ عند إغلاق النافذة أو الصفحة يكتمل ولا يُقطع
      const r = await fetch(`/api/elevators/${id}/notes`, { method: "PUT", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ notes: value }) });
      if (!r.ok) throw new Error();
      saved.current = value; setState("saved");
    } catch { setState("error"); }
  }
  // ما لم يُحفظ عند إغلاق النافذة يُحفظ قبل إزالتها
  useEffect(() => () => { if (timer.current) void save(latest.current); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section aria-labelledby={`notes-${id}`}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <label id={`notes-${id}`} htmlFor={`notes-input-${id}`} className="text-sm font-semibold text-foreground">ملاحظات</label>
        <span aria-live="polite" className="text-xs text-muted-foreground">
          {state === "saving" ? "جارٍ الحفظ…" : state === "saved" ? "حُفظت" : state === "error" ? <span className="text-destructive">تعذّر الحفظ</span> : null}
        </span>
      </div>
      {editable ? (
        <Textarea id={`notes-input-${id}`} rows={4} maxLength={4000} value={text} placeholder="خصوصيات المصعد وما يلزم معرفته عند الصيانة…"
          className="min-h-24 rounded-xl border-border bg-white text-base md:text-sm"
          onChange={(e) => { const v = e.target.value; setText(v); latest.current = v; setState("idle"); if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => void save(v), 1000); }}
          onBlur={() => void save(text)} />
      ) : (
        <p className="whitespace-pre-wrap rounded-xl border border-border px-3.5 py-3 text-sm text-foreground">{text || <span className="text-muted-foreground">لا ملاحظات.</span>}</p>
      )}
    </section>
  );
}
