"use client";

import { Building2, MapPin, MessageCircle, Phone, ShieldCheck, TriangleAlert, UserRound, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { phoneDisplay, telNumber, waNumber } from "@/lib/phone";
import type { VisitContacts } from "@/lib/visit-types";

const action = "press-feedback inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition-colors sm:flex-none";

/** صف جهة اتصال: الاسم والرقم، وزرّا اتصال وواتساب (يُعطَّلان إن لم يوجد رقم صالح) */
function ContactRow({ icon: Icon, role, name, phone, primary }: { icon: LucideIcon; role: string; name: string; phone: string; primary?: boolean }) {
  const tel = telNumber(phone), wa = waNumber(phone);
  return (
    <div className={cn("flex flex-col gap-3 rounded-2xl border p-3.5 sm:flex-row sm:items-center", primary ? "border-sky-100 bg-sky-50/50" : "border-border bg-white")}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className={cn("grid size-10 shrink-0 place-items-center rounded-full", primary ? "bg-sky-100 text-sky-700" : "bg-amber-50 text-amber-700")}>
          <Icon aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{role}{primary && <span className="ms-1.5 inline-block rounded-full bg-sky-100 px-2 py-1 align-middle text-[11px] leading-none font-semibold text-sky-700">الأساسي</span>}</div>
          <div className="truncate font-semibold">{name || "غير مسجل"}</div>
          <bdi dir="ltr" className="block text-sm text-muted-foreground">{phone ? phoneDisplay(phone) : "لا يوجد رقم"}</bdi>
        </div>
      </div>
      {tel && (
        <div className="flex gap-2">
          <a href={`tel:${tel}`} aria-label={`اتصال بـ${role} ${name}`} className={cn(action, "bg-sky-600 text-white hover:bg-sky-700")}>
            <Phone aria-hidden="true" className="size-4" />اتصال
          </a>
          {wa && (
            <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={`واتساب ${role} ${name}`} className={cn(action, "bg-green-50 text-green-700 hover:bg-green-100")}>
              <MessageCircle aria-hidden="true" className="size-4" />واتساب
            </a>
          )}
        </div>
      )}
    </div>
  );
}

/** بطاقة الفني في الزيارة: اسم الفندق، الشركة، الموقع ونوع المصعد، ثم المالك (أساسي) والحارس (بديل) */
export function VisitContactCard({ c }: { c: VisitContacts }) {
  return (
    <section aria-label="بطاقة المبنى وجهات الاتصال" className="rounded-2xl border border-border bg-white p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-secondary text-foreground">
          <Building2 aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-lg leading-tight font-bold">{c.hotelName || "—"}</div>
          {c.companyName && <div className="mt-0.5 text-sm text-muted-foreground">{c.companyName}</div>}
          {(c.location || c.elevatorType) && (
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-medium">
              {c.location && <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1"><MapPin aria-hidden="true" className="size-3.5" />{c.location}</span>}
              {c.elevatorType && <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1"><Wrench aria-hidden="true" className="size-3.5" />{c.elevatorType}</span>}
            </div>
          )}
        </div>
      </div>
      <div className="mt-4 flex flex-col gap-2.5">
        <ContactRow icon={UserRound} role="المالك" name={c.ownerName} phone={c.ownerPhone} primary />
        {c.guardName || c.guardPhone ? (
          <ContactRow icon={ShieldCheck} role="حارس المبنى (بديل)" name={c.guardName} phone={c.guardPhone} />
        ) : null}
        {!c.guardPhone && (
          <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />
            لا يوجد رقم حارس مسجل لهذا المبنى. يُضاف من العقد في «حارس المبنى».
          </p>
        )}
      </div>
    </section>
  );
}
