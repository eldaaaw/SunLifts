"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlarmClock, ClipboardList, Loader2, Package, PackageCheck, Plus, ReceiptText, Siren, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { fmtDateTime } from "./archive-ui";
import { pmFetch } from "./pm-client";
import { Button } from "./ui/button";
import { ChoiceSelect } from "./ui/choice-select";
import { Combobox } from "./ui/combobox";
import { fieldClassName } from "./ui/field";
import { durationLabel, fmtQty, LEVEL_LABEL, MILESTONE_LABEL, REASON_LABEL, slaOf, USAGE_LABEL, type DispatchAction, type DispatchEvent, type EscalationLevel, type PartOption, type TicketOps, type UsageAction } from "@/lib/dispatch-types";
import { PRIORITY_LABEL, TICKET_LABEL, TICKET_PRIORITIES, type Ticket, type TicketPriority, type TicketStatus } from "@/lib/tickets";

// أقسام التوزيع والقطع في نافذة البلاغ، وشارتا المهلة والتصعيد (للموظفين فقط)
const pill = "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold";
export function SlaBadge({ ticket: t, now }: { ticket: Ticket; now: number }) {
  const s = slaOf(t, now);
  if (!s) return null;
  const soon = !s.overdue && s.minutesLeft <= 30;
  return <span className={`${pill} ${s.overdue ? "bg-red-100 text-red-700" : soon ? "bg-amber-100 text-amber-800" : "bg-secondary text-foreground"}`}><AlarmClock aria-hidden="true" className="size-3.5" />{s.overdue ? `تأخر ${MILESTONE_LABEL[s.milestone]} ${durationLabel(s.minutesLeft)}` : `${MILESTONE_LABEL[s.milestone]} خلال ${durationLabel(s.minutesLeft)}`}</span>;
}
export function EscalationBadge({ level }: { level: 0 | EscalationLevel }) {
  if (!level) return null;
  return <span className={`${pill} ${level === 3 ? "bg-red-600 text-white" : level === 2 ? "bg-red-100 text-red-700" : "bg-orange-100 text-orange-800"}`}><Siren aria-hidden="true" className="size-3.5" />تصعيد: {LEVEL_LABEL[level]}</span>;
}

const status = (s: string) => TICKET_LABEL[s as TicketStatus] ?? s;
function eventText(e: DispatchEvent): string {
  switch (e.kind) {
    case "acknowledged": return "استلم البلاغ";
    case "arrived": return "سجّل الوصول إلى الموقع";
    case "assigned": return `كلّف: ${e.to}`;
    case "unassigned": return "ألغى التكليف";
    case "priority": return `غيّر الأهمية من «${PRIORITY_LABEL[e.from as TicketPriority]}» إلى «${PRIORITY_LABEL[e.to as TicketPriority]}»`;
    case "status": return `نقل البلاغ من «${status(e.from)}» إلى «${status(e.to)}»`;
    case "note": return e.note;
  }
}
const card = "rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5", h3 = "flex items-center gap-1.5 text-xs font-medium text-muted-foreground";
const small = "press-feedback inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold disabled:opacity-50";

export function TicketOpsSections({ ticket: t, canDispatch, canQuote, onSaved }: { ticket: Ticket; canDispatch: boolean; canQuote: boolean; onSaved: (t: Ticket) => void }) {
  const router = useRouter();
  const [ops, setOps] = useState<TicketOps | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const url = `/api/tickets/${t.id}`, open = t.status !== "resolved";
  const load = useCallback(async (signal?: { off: boolean }) => {
    try { const j = await pmFetch<TicketOps>(`${url}/dispatch`, "GET"); if (!signal?.off) { setOps(j); setFailed(false); } }
    catch { if (!signal?.off) setFailed(true); }
  }, [url]);
  // يُعاد التحميل عند فتح البلاغ وعند كل تغيير محفوظ فيه
  const version = [t.status, t.acknowledgedAt, t.priority, t.escalation, t.assignment?.at, t.slaStartedAt].join("|");
  useEffect(() => { const s = { off: false }; void (async () => { await load(s); })(); return () => { s.off = true; }; }, [load, version]);

  async function run(key: string, fn: () => Promise<unknown>, message: string): Promise<boolean> {
    setBusy(key);
    try { await fn(); await load(); toast.success(message); return true; }
    catch (e) { toast.error((e as Error).message); return false; } finally { setBusy(null); }
  }
  const act = (a: DispatchAction, message: string) => run(a.action, async () => onSaved(await pmFetch<Ticket>(`${url}/dispatch`, "POST", a)), message);
  const settle = (id: string, action: UsageAction, message: string) => run(id, () => pmFetch(`${url}/parts/${id}`, "PATCH", { action }), message);
  async function quote() {
    setBusy("quote");
    try { const q = await pmFetch<{ id: string }>(`${url}/parts-quote`, "POST"); router.push(`/documents/${q.id}`); }
    catch (e) { toast.error((e as Error).message); setBusy(null); }
  }
  const toQuote = ops?.parts.filter((p) => !p.quoted && (p.status === "reserved" || p.status === "consumed")).length ?? 0;

  return (
    <>
      <section aria-labelledby="ticket-dispatch" className={card}>
        <div className="flex items-center justify-between gap-3">
          <h3 id="ticket-dispatch" className={h3}><Siren aria-hidden="true" className="size-4" />التوزيع</h3>
          {canDispatch && open && !escalating && <button type="button" onClick={() => setEscalating(true)} className={`${small} text-red-700 hover:bg-red-50`}>تصعيد</button>}
        </div>
        <dl className="mt-2 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">الاستلام</dt><dd>{t.acknowledgedAt ? fmtDateTime(t.acknowledgedAt) : "لم يُستلم بعد"}</dd></div>
          <div className="flex items-center justify-between gap-3"><dt className="text-muted-foreground">الوصول</dt><dd>{t.arrivedAt ? fmtDateTime(t.arrivedAt) : "—"}</dd></div>
          {canDispatch && open && (
            <div className="flex items-center justify-between gap-3"><dt><label htmlFor="to-pr" className="text-muted-foreground">الأهمية</label></dt>
              <dd className="w-40"><ChoiceSelect id="to-pr" value={t.priority} onValueChange={(p) => { if (p !== t.priority) void act({ action: "priority", priority: p }, "حُفظت الأهمية"); }} options={TICKET_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))} /></dd></div>
          )}
        </dl>
        {t.status === "open" && !t.acknowledgedAt && <Button type="button" variant="secondary" size="lg" disabled={busy !== null} className="mt-3 w-full rounded-xl font-semibold text-primary" onClick={() => void act({ action: "acknowledge" }, "سُجّل استلام البلاغ")}>{busy === "acknowledge" && <Loader2 data-icon="inline-start" className="animate-spin" />}استلام البلاغ</Button>}
        {escalating && <EscalateForm busy={busy === "escalate"} onCancel={() => setEscalating(false)} onSubmit={async (level, why) => { if (await act({ action: "escalate", level, note: why }, "صُعّد البلاغ وأُشعر المعنيون")) setEscalating(false); }} />}
      </section>

      <section aria-labelledby="ticket-parts" className={card}>
        <div className="flex items-center justify-between gap-3">
          <h3 id="ticket-parts" className={h3}><Package aria-hidden="true" className="size-4" />قطع الغيار</h3>
          {open && ops && !adding && <button type="button" onClick={() => setAdding(true)} className={`${small} text-primary hover:bg-primary/5`}><Plus aria-hidden="true" className="size-4" />حجز قطعة</button>}
        </div>
        {!ops ? <p className="mt-2 text-sm text-muted-foreground">{failed ? <>تعذّر التحميل. <button type="button" className="min-h-11 font-semibold text-primary" onClick={() => void load()}>إعادة المحاولة</button></> : "جارٍ التحميل…"}</p>
          : ops.parts.length === 0 && !adding ? <p className="mt-2 text-sm text-muted-foreground">لا قطع على هذا البلاغ.</p> : (
            <ul className="mt-2 divide-y divide-border/40">
              {ops.parts.map((p) => {
                const off = p.status === "released" || p.status === "returned";
                return (
                  <li key={p.id} className="py-2.5 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <p className={`min-w-0 ${off ? "text-muted-foreground line-through" : "font-medium"}`}>{p.name} <bdi dir="ltr" className="text-xs font-normal text-muted-foreground">{p.code}</bdi></p>
                      <p className="shrink-0 tabular-nums">{fmtQty(p.quantity)} {p.unit}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="text-xs text-muted-foreground">{USAGE_LABEL[p.status]}{p.by && ` · ${p.by}`}{p.quoted && " · في عرض السعر"}</span>
                      {!off && <span className="ms-auto flex">
                        {p.status === "reserved" ? <>
                          <button type="button" disabled={busy !== null} onClick={() => void settle(p.id, "release", "أُلغي الحجز")} className={`${small} text-muted-foreground hover:bg-secondary`}><X aria-hidden="true" className="size-4" />إلغاء الحجز</button>
                          <button type="button" disabled={busy !== null} onClick={() => void settle(p.id, "consume", "صُرفت القطعة من المخزون")} className={`${small} text-primary hover:bg-primary/5`}>{busy === p.id ? <Loader2 className="size-4 animate-spin" /> : <PackageCheck aria-hidden="true" className="size-4" />}صرف</button>
                        </> : <button type="button" disabled={busy !== null} onClick={() => void settle(p.id, "return", "أُعيدت القطعة إلى المخزون")} className={`${small} text-muted-foreground hover:bg-secondary`}><Undo2 aria-hidden="true" className="size-4" />إرجاع</button>}
                      </span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        {adding && ops && <ReserveForm options={ops.options} busy={busy === "reserve"} onCancel={() => setAdding(false)} onSubmit={async (partId, quantity) => { if (await run("reserve", () => pmFetch(`${url}/parts`, "POST", { partId, quantity }), "حُجزت القطعة للبلاغ")) setAdding(false); }} />}
        {canQuote && toQuote > 0 && <Button type="button" variant="secondary" size="lg" disabled={busy !== null} className="mt-3 w-full rounded-xl font-semibold text-primary" onClick={() => void quote()}>{busy === "quote" ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <ReceiptText data-icon="inline-start" />}{t.quote ? "إضافة القطع إلى عرض السعر" : "مسودة عرض سعر بالقطع"}</Button>}
      </section>

      <section aria-labelledby="ticket-log" className={card}>
        <h3 id="ticket-log" className={h3}><ClipboardList aria-hidden="true" className="size-4" />السجل الداخلي</h3>
        <p className="mt-1 text-xs text-muted-foreground">للفريق فقط، لا يظهر في بوابة العملاء.</p>
        <form className="mt-2 flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); if (note.trim() && await act({ action: "note", note }, "أُضيفت الملاحظة")) setNote(""); }}>
          <label htmlFor="to-note" className="sr-only">ملاحظة داخلية</label>
          <textarea id="to-note" rows={1} maxLength={1000} placeholder="ملاحظة داخلية" className={`${fieldClassName} h-auto min-h-11 flex-1 resize-y py-2.5`} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button type="submit" disabled={!note.trim() || busy !== null} className="rounded-xl px-4">إضافة</Button>
        </form>
        {ops && (ops.events.length > 0 || ops.escalations.length > 0) && (
          <ul className="mt-3 space-y-2.5 text-sm">
            {[...ops.events.map((e) => ({ id: e.id, at: e.at, by: e.by, text: eventText(e), alert: false })),
              ...ops.escalations.map((x) => ({ id: x.id, at: x.at, by: x.by || "تلقائي", text: `تصعيد (${LEVEL_LABEL[x.level]}): ${REASON_LABEL[x.reason]}${x.note && ` — ${x.note}`}${x.past ? " (قبل إعادة الفتح)" : ""}`, alert: true }))]
              .sort((a, b) => b.at.localeCompare(a.at)).map((x) => (
                <li key={x.id}><p className={`whitespace-pre-wrap ${x.alert ? "font-medium text-red-700" : ""}`}>{x.text}</p><p className="text-xs text-muted-foreground">{[x.by, fmtDateTime(x.at)].filter(Boolean).join(" · ")}</p></li>
              ))}
          </ul>
        )}
      </section>
    </>
  );
}

function ReserveForm({ options, busy, onCancel, onSubmit }: { options: PartOption[]; busy: boolean; onCancel: () => void; onSubmit: (partId: string, quantity: number) => void }) {
  const [part, setPart] = useState<PartOption | null>(null);
  const [qty, setQty] = useState("1");
  if (!options.length) return <p className="mt-2 rounded-xl bg-muted/50 px-3 py-2.5 text-sm text-muted-foreground">لا قطع في المخزون بعد. تُضاف من صفحة «قطع الغيار».</p>;
  const over = part !== null && Number(qty) > part.available;
  return (
    <form className="mt-3 space-y-3 border-t border-border/40 pt-3" onSubmit={(e) => { e.preventDefault(); if (part) onSubmit(part.id, Number(qty)); }}>
      <div><label htmlFor="tp-part" className="mb-1.5 block text-sm font-medium">القطعة</label>
        <Combobox id="tp-part" inline items={options} value={part} onChange={setPart} getKey={(o) => o.id} getLabel={(o) => o.name} getSearchText={(o) => [o.name, o.code]} placeholder="اسم القطعة أو رمزها"
          renderItem={(o) => <><span className="block truncate">{o.name}</span><span className="block text-xs text-muted-foreground"><bdi dir="ltr">{o.code}</bdi> · المتاح {fmtQty(o.available)} {o.unit}</span></>} /></div>
      <div><label htmlFor="tp-qty" className="mb-1.5 block text-sm font-medium">الكمية{part && ` (المتاح ${fmtQty(part.available)} ${part.unit})`}</label>
        <input id="tp-qty" type="number" inputMode="decimal" min="0.01" step="0.01" required aria-invalid={over} className={fieldClassName} value={qty} onChange={(e) => setQty(e.target.value)} />
        {over && <p role="alert" className="mt-1 text-sm text-red-700">الكمية أكبر من المتاح</p>}</div>
      <div className="flex gap-2"><Button type="submit" disabled={busy || !part || over || !(Number(qty) > 0)} className="flex-1 rounded-xl font-semibold">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}حجز</Button><Button type="button" variant="secondary" disabled={busy} onClick={onCancel} className="rounded-xl px-4">إلغاء</Button></div>
    </form>
  );
}

function EscalateForm({ busy, onCancel, onSubmit }: { busy: boolean; onCancel: () => void; onSubmit: (level: EscalationLevel, note: string) => void }) {
  const [level, setLevel] = useState<"1" | "2" | "3">("2");
  const [why, setWhy] = useState("");
  return (
    <form className="mt-3 space-y-3 border-t border-border/40 pt-3" onSubmit={(e) => { e.preventDefault(); if (why.trim()) onSubmit(Number(level) as EscalationLevel, why); }}>
      <div><label htmlFor="es-l" className="mb-1.5 block text-sm font-medium">تصعيد إلى</label><ChoiceSelect id="es-l" value={level} onValueChange={setLevel} options={[{ value: "1", label: "المستوى الأول (المستلم)" }, { value: "2", label: "المستوى الثاني (الموزّعون)" }, { value: "3", label: "الإدارة" }]} /></div>
      <div><label htmlFor="es-n" className="mb-1.5 block text-sm font-medium">السبب</label><textarea id="es-n" rows={2} required maxLength={1000} className={`${fieldClassName} h-auto resize-y py-2.5`} value={why} onChange={(e) => setWhy(e.target.value)} /></div>
      <div className="flex gap-2"><Button type="submit" disabled={busy || !why.trim()} className="flex-1 rounded-xl bg-red-600 font-semibold text-white hover:bg-red-700">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}تصعيد</Button><Button type="button" variant="secondary" disabled={busy} onClick={onCancel} className="rounded-xl px-4">إلغاء</Button></div>
    </form>
  );
}
