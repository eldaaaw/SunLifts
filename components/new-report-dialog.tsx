"use client";

import { toast } from "sonner";
import { useState, type FormEvent, type ReactNode } from "react";
import { Info, Plus, Siren, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { fieldClassName } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { defaultReceiverId, PRIORITY_HINT, PRIORITY_LABEL, TICKET_PRIORITIES, type Ticket, type TicketClient, type TicketPriority, type TicketReceiver } from "@/lib/tickets";

// elevatorId: المصعد المسجّل؛ contractRootId: عقد المصعد المشتق من مواقع العقود (الخادم يتحقق من ملكيتهما للعميل)
// receiverUserId: المستلم (يتحقق الخادم من أهليته ويكتب اسمه بنفسه)
export type NewReport = Pick<Ticket, "client" | "location" | "description" | "priority" | "reporterPhone"> & { receiverUserId: string; clientId?: string; elevatorId?: string; contractRootId?: string };

const OTHER = "__other";

const elevatorCount = (n: number) =>
  n === 0 ? "بلا عقد فعّال" : n === 1 ? "مصعد واحد" : n === 2 ? "مصعدان" : n <= 10 ? `${n} مصاعد` : `${n} مصعداً`;

const PRIORITY_STYLE: Record<TicketPriority, { icon: LucideIcon; selected: string; idleIcon: string }> = {
  normal: { icon: Info, selected: "bg-blue-50 border-blue-200 text-blue-700", idleIcon: "text-blue-500" },
  high: { icon: TriangleAlert, selected: "bg-orange-50 border-orange-200 text-orange-700", idleIcon: "text-orange-500" },
  critical: { icon: Siren, selected: "bg-red-50 border-red-200 text-red-700", idleIcon: "text-red-500" },
};

/** receivers: المستلمون المؤهّلون؛ meId: المستخدم الحالي (يُختار افتراضياً إن كان منهم، وإلا أولهم) */
export function NewReportDialog({ clients, receivers, meId, onCreate }: { clients: TicketClient[]; receivers: TicketReceiver[]; meId: string; onCreate: (r: NewReport) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        {/* على الجوال زر دائري بعلامة + فقط (يبقى رأس الصفحة سطراً واحداً)، وعلى الشاشة الواسعة بنصه */}
        <Button size="action" aria-label="بلاغ جديد" className="max-sm:size-11 max-sm:px-0">
          <Plus data-icon="inline-start" className="max-sm:size-5" />
          <span className="max-sm:sr-only">بلاغ جديد</span>
        </Button>
      </SheetTrigger>
      <SheetContent
        // Esc يغلق قائمة البحث المفتوحة أولاً، لا النافذة كلها
        onEscapeKeyDown={(e) => { if ((e.target as HTMLElement | null)?.getAttribute?.("aria-expanded") === "true") e.preventDefault(); }}
      >
        <SheetHeader>
          <SheetTitle>تسجيل بلاغ جديد</SheetTitle>
          <SheetDescription>بيانات العطل كما وصلت من العميل.</SheetDescription>
        </SheetHeader>
        {/* المحتوى يُركَّب عند كل فتح، فيبدأ النموذج فارغاً دائماً */}
        {/* يُغلق بعد أن يحفظه الخادم فقط؛ وإلا يبقى النموذج ببياناته مع رسالة الخطأ */}
        <NewReportForm clients={clients} receivers={receivers} defaultReceiver={defaultReceiverId(receivers, meId)} onSubmit={async (r) => {
          try { await onCreate(r); setOpen(false); }
          catch (x) { toast.error(x instanceof Error ? x.message : "تعذّر تسجيل البلاغ"); }
        }} />
      </SheetContent>
    </Sheet>
  );
}

type Errors = Partial<Record<"client" | "location" | "receiver" | "phone" | "description", string>>;

function NewReportForm({ clients, receivers, defaultReceiver, onSubmit }: { clients: TicketClient[]; receivers: TicketReceiver[]; defaultReceiver: string; onSubmit: (r: NewReport) => Promise<void> }) {
  const [saving, setSaving] = useState(false);
  const [client, setClient] = useState<TicketClient | null>(null);
  const [elevator, setElevator] = useState("");
  const [customLocation, setCustomLocation] = useState("");
  const [receiver, setReceiver] = useState(defaultReceiver);
  const [priority, setPriority] = useState<TicketPriority>("normal");
  const [phone, setPhone] = useState("");
  const [description, setDescription] = useState("");
  const [errors, setErrors] = useState<Errors>({});

  const elevators = client?.elevators ?? [];
  const manualLocation = client !== null && (elevators.length === 0 || elevator === OTHER);

  const clearError = (k: keyof Errors) => setErrors((e) => (e[k] ? { ...e, [k]: undefined } : e));

  function chooseClient(c: TicketClient | null) {
    setClient(c);
    setElevator(c?.elevators.length === 1 ? c.elevators[0].id : "");
    setCustomLocation("");
    clearError("client"); clearError("location");
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const location = manualLocation ? customLocation.trim() : elevators.find((x) => x.id === elevator)?.label ?? "";
    const digits = phone.replace(/\D/g, "");
    const next: Errors = {
      client: client ? undefined : "اختر العميل من القائمة",
      location: !client || location ? undefined : manualLocation ? "اكتب موقع المصعد" : "اختر المصعد",
      receiver: receivers.some((r) => r.id === receiver) ? undefined : "اختر مستلم البلاغ",
      phone: phone.trim() && (digits.length < 9 || digits.length > 15) ? "رقم الجوال غير صحيح" : undefined,
      description: description.trim() ? undefined : "صف المشكلة باختصار",
    };
    setErrors(next);
    const firstInvalid = (["client", "location", "receiver", "phone", "description"] as const).find((k) => next[k]);
    if (firstInvalid) {
      e.currentTarget.querySelector<HTMLElement>(`[data-field="${firstInvalid}"] :is(input, select, textarea)`)?.focus();
      return;
    }
    if (saving) return;
    setSaving(true);
    const picked = manualLocation ? undefined : elevators.find((x) => x.id === elevator);
    void onSubmit({ clientId: client!.id, client: client!.name, location, description: description.trim(), priority, receiverUserId: receiver, reporterPhone: phone.trim(),
      elevatorId: picked?.elevatorId, contractRootId: picked?.contractRootId }).finally(() => setSaving(false));
  }

  return (
    <form noValidate onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <SheetBody className="space-y-5">
        <Field name="client" label="العميل" error={errors.client}>
          {(a) => (
            <Combobox
              id="report-client"
              items={clients}
              value={client}
              onChange={chooseClient}
              onQueryChange={() => clearError("client")}
              getKey={(c) => c.id}
              getLabel={(c) => c.name}
              getSearchText={(c) => [c.name, c.phone]}
              placeholder="ابحث باسم العميل أو رقمه"
              emptyText="لا يوجد عميل بهذا الاسم"
              renderItem={(c) => (
                <span className="flex items-center justify-between gap-3">
                  <span className="truncate">{c.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{elevatorCount(c.elevators.length)}</span>
                </span>
              )}
              {...a}
            />
          )}
        </Field>

        <Field name="location" label="موقع المصعد" error={errors.location}
          hint={!client ? "يتاح بعد اختيار العميل." : elevators.length === 0 ? "لا توجد مصاعد مسجلة بعقد فعّال لهذا العميل؛ اكتب الموقع." : undefined}>
          {(a) => (
            <div className="space-y-2">
              {(!client || elevators.length > 0) && (
                <Select id="report-location" disabled={!client} value={elevator} onChange={(e) => { setElevator(e.target.value); clearError("location"); }} {...(manualLocation ? {} : a)}>
                  <option value="" disabled>{client ? "اختر المصعد" : "اختر العميل أولاً"}</option>
                  {elevators.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                  {client && <option value={OTHER}>موقع آخر غير مسجل…</option>}
                </Select>
              )}
              {manualLocation && (
                <input id={elevators.length === 0 ? "report-location" : "report-location-text"} className={fieldClassName} value={customLocation}
                  onChange={(e) => { setCustomLocation(e.target.value); clearError("location"); }}
                  placeholder="الحي، المدينة — وصف المصعد" aria-label={elevators.length === 0 ? undefined : "موقع المصعد غير المسجل"} {...a} />
              )}
            </div>
          )}
        </Field>

        <Field name="receiver" label="مستلم البلاغ" error={errors.receiver}
          hint={receivers.length === 0 ? "لا يوجد مستخدم نشط يتابع البلاغات. أضفه من «المستخدمون والصلاحيات»." : undefined}>
          {(a) => (
            <Select id="report-receiver" value={receiver} disabled={receivers.length === 0} onChange={(e) => { setReceiver(e.target.value); clearError("receiver"); }} {...a}>
              {!receivers.some((r) => r.id === receiver) && <option value="" disabled>اختر المستلم</option>}
              {receivers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
          )}
        </Field>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">درجة الأهمية</legend>
          <div className="grid grid-cols-3 gap-2">
            {TICKET_PRIORITIES.map((p) => {
              const s = PRIORITY_STYLE[p];
              const checked = priority === p;
              return (
                <label key={p} className={`press-feedback flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border px-2 py-3 text-center has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/30 ${checked ? s.selected : "border-border/50 bg-white text-foreground/80 hover:bg-black/[0.02]"}`}>
                  <input type="radio" name="priority" value={p} checked={checked} onChange={() => setPriority(p)} className="sr-only" />
                  <s.icon aria-hidden="true" className={`size-5 ${checked ? "" : s.idleIcon}`} strokeWidth={1.75} />
                  <span className="text-sm font-semibold">{PRIORITY_LABEL[p]}</span>
                  <span className={`text-xs ${checked ? "opacity-85" : "text-muted-foreground"}`}>{PRIORITY_HINT[p]}</span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <Field name="phone" label="رقم المُبلغ" optional hint="الشخص الموجود في الموقع." error={errors.phone}>
          {(a) => (
            <input id="report-phone" type="tel" inputMode="tel" dir="ltr" autoComplete="off" className={`${fieldClassName} text-right`}
              value={phone} onChange={(e) => { setPhone(e.target.value); clearError("phone"); }} placeholder="05XXXXXXXX" {...a} />
          )}
        </Field>

        <Field name="description" label="وصف المشكلة" error={errors.description}>
          {(a) => (
            <textarea id="report-description" rows={4} className={`${fieldClassName} resize-none py-2.5 leading-relaxed`}
              value={description} onChange={(e) => { setDescription(e.target.value); clearError("description"); }} placeholder="ماذا لاحظ العميل؟ مثال: المصعد متوقف بين الدورين الثالث والرابع." {...a} />
          )}
        </Field>
      </SheetBody>

      <SheetFooter>
        <Button type="submit" size="lg" disabled={saving} className="min-h-11 w-full rounded-xl text-base font-bold">{saving ? "جارٍ التسجيل…" : "تسجيل البلاغ"}</Button>
      </SheetFooter>
    </form>
  );
}

/** عنوان الحقل وتلميحه ورسالة خطئه، مربوطة به عبر aria-describedby */
function Field({ name, label, hint, error, optional, children }: {
  name: string; label: string; hint?: string; error?: string; optional?: boolean;
  children: (aria: { "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode;
}) {
  const hintId = hint && !error ? `report-${name}-hint` : undefined;
  const errorId = error ? `report-${name}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  return (
    <div data-field={name}>
      <label htmlFor={`report-${name}`} className="mb-1.5 flex items-baseline gap-1.5 text-sm font-medium">
        {label}
        {optional && <span className="text-xs font-normal text-muted-foreground">(اختياري)</span>}
      </label>
      {children({ "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {error && <p id={errorId} className="mt-1.5 text-sm text-destructive">{error}</p>}
      {hintId && <p id={hintId} className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
