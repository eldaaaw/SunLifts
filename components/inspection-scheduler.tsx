"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, ChevronRight, Handshake, Loader2, MapPin, Phone, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Combobox } from "./ui/combobox";
import { fieldClassName } from "./ui/field";
import { inspectionScheduleSchema } from "@/lib/inspection-types";

export type SchedulerClient = { id: string; name: string; phone: string };
type Form = { clientId: string; clientName: string; phone: string; mapUrl: string; scheduledAt: string; agentId: string };
type Key = keyof Omit<Form, "clientId">;

/** صف واحد في المجموعة: العنوان بأيقونته ثم الحقل، وخطأ الحقل تحته */
function Row({ id, icon, label, error, children }: { id: string; icon: React.ReactNode; label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-3.5">
      <label htmlFor={id} className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
        <span aria-hidden="true" className="text-primary">{icon}</span>{label}
      </label>
      {children}
      {error && <p id={`${id}-err`} className="mt-1.5 text-sm text-red-700">{error}</p>}
    </div>
  );
}

/**
 * المرحلة الأولى: جدولة المعاينة (العميل، الجوال، رابط الموقع، الموعد، والمندوب إن وُجد).
 * المواصفات الفنية وقائمة الفحص يعبّئها الفني في الموقع من شاشة التنفيذ، ولا يرى فيها المندوب.
 * agents فارغة لمن لا يملك صلاحية المناديب، فلا تظهر الخانة.
 */
export function InspectionScheduler({ clients, agents }: { clients: SchedulerClient[]; agents: { id: string; name: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState<Form>({ clientId: "", clientName: "", phone: "", mapUrl: "", scheduledAt: "", agentId: "" });
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const picked = clients.find((c) => c.id === f.clientId) ?? null;

  const set = (k: Key, v: string) => { setF((s) => ({ ...s, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };
  const aria = (k: Key, id: string) => ({ "aria-invalid": errors[k] ? true : undefined, "aria-describedby": errors[k] ? `${id}-err` : undefined });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    // نفس مخطط الخادم، فيظهر كل خطأ تحت خانته قبل الإرسال
    const parsed = inspectionScheduleSchema.safeParse(f);
    if (!parsed.success) {
      const out: Partial<Record<Key, string>> = {};
      for (const i of parsed.error.issues) { const k = i.path[0] as Key; out[k] ??= i.message; }
      setErrors(out);
      const first = (["clientName", "phone", "mapUrl", "scheduledAt"] as Key[]).find((k) => out[k]);
      if (first) document.getElementById(`sch-${first}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/inspections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((Array.isArray(j.issues) ? j.issues[0]?.message : null) ?? j.error ?? "تعذّرت الجدولة");
      toast.success("تمت جدولة المعاينة");
      router.push(`/inspections/${j.id}`);
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header>
        <Link href="/inspections" className="press-feedback -ms-2 inline-flex min-h-11 items-center gap-0.5 rounded-full pe-3 ps-1 text-[17px] text-primary hover:bg-black/5">
          <ChevronRight aria-hidden="true" className="size-6" />المعاينات
        </Link>
        <h1 className="type-large-title mt-1">جدولة معاينة</h1>
        <p className="mt-1 text-sm text-muted-foreground">بيانات الزيارة فقط. المواصفات وقائمة الفحص يعبّئها الفني في الموقع.</p>
      </header>

      <form noValidate onSubmit={submit} className="space-y-5">
        <fieldset disabled={busy} className="min-w-0 divide-y divide-border/60 overflow-visible rounded-3xl border-0 bg-white p-0 shadow-[0_2px_10px_rgba(0,0,0,0.04)] ring-1 ring-black/5">
          <Row id="sch-clientName" icon={<UserRound className="size-4" />} label="العميل" error={errors.clientName}>
            <Combobox id="sch-clientName" items={clients} value={picked}
              getKey={(c) => c.id} getLabel={(c) => c.name} getSearchText={(c) => [c.name, c.phone]}
              renderItem={(c) => <span className="flex items-center justify-between gap-3"><span className="truncate">{c.name}</span>{c.phone && <bdi dir="ltr" className="shrink-0 text-xs tabular-nums text-muted-foreground">{c.phone}</bdi>}</span>}
              placeholder="ابحث عن عميل أو اكتب اسماً جديداً" emptyText="عميل جديد: يُسجَّل بهذا الاسم"
              onQueryChange={(q) => { setF((s) => ({ ...s, clientId: "", clientName: q })); setErrors((e) => ({ ...e, clientName: undefined })); }}
              onChange={(c) => {
                // null من زر المسح (الاسم يُمسح معه)، أو من الكتابة بعد الاختيار (onQueryChange سبقه ومسح المعرّف فيبقى ما كُتب)
                if (!c) { setF((s) => ({ ...s, clientId: "", clientName: s.clientId ? "" : s.clientName })); return; }
                setF((s) => ({ ...s, clientId: c.id, clientName: c.name, phone: c.phone || s.phone }));
                setErrors((e) => ({ ...e, clientName: undefined, phone: c.phone ? undefined : e.phone }));
              }}
              {...aria("clientName", "sch-clientName")} />
          </Row>
          <Row id="sch-phone" icon={<Phone className="size-4" />} label="رقم الجوال" error={errors.phone}>
            <input id="sch-phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="05xxxxxxxx"
              className={`${fieldClassName} text-right tabular-nums`} value={f.phone} onChange={(e) => set("phone", e.target.value)} {...aria("phone", "sch-phone")} />
          </Row>
          <Row id="sch-mapUrl" icon={<MapPin className="size-4" />} label="رابط الموقع (خرائط Google)" error={errors.mapUrl}>
            <input id="sch-mapUrl" type="url" inputMode="url" autoComplete="off" dir="ltr" placeholder="https://maps.app.goo.gl/…"
              className={`${fieldClassName} text-right`} value={f.mapUrl} onChange={(e) => set("mapUrl", e.target.value)} {...aria("mapUrl", "sch-mapUrl")} />
          </Row>
          <Row id="sch-scheduledAt" icon={<CalendarClock className="size-4" />} label="موعد المعاينة" error={errors.scheduledAt}>
            <input id="sch-scheduledAt" type="datetime-local" className={`${fieldClassName} tabular-nums`} value={f.scheduledAt}
              onChange={(e) => set("scheduledAt", e.target.value)} {...aria("scheduledAt", "sch-scheduledAt")} />
          </Row>
          {agents.length > 0 && (
            <Row id="sch-agentId" icon={<Handshake className="size-4" />} label="المندوب" error={errors.agentId}>
              <select id="sch-agentId" className={fieldClassName} value={f.agentId} onChange={(e) => set("agentId", e.target.value)} {...aria("agentId", "sch-agentId")}>
                <option value="">بدون مندوب</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Row>
          )}
        </fieldset>

        {err && <p role="alert" className="rounded-2xl bg-red-50 p-3.5 text-sm text-red-800 ring-1 ring-inset ring-red-600/20">{err}</p>}

        <Button type="submit" size="lg" disabled={busy} className="w-full rounded-xl text-base font-bold">
          {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الجدولة…" : "جدولة المعاينة"}
        </Button>
      </form>
    </div>
  );
}
