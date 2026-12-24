"use client";

import { useDeferredValue, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Ban, ChevronLeft, Phone, Plus, SlidersHorizontal, Users } from "lucide-react";
import { SearchBar } from "@/components/ui/search-bar";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { fieldClassName } from "@/components/ui/field";
import { searchItems } from "@/lib/arabic-search";
import { phoneDisplay, waNumber } from "@/lib/phone";

export type ClientListRow = {
  id: string; name: string; phone: string; contactPerson: string; address: string; vatNumber: string;
  contracts: number; quotes: number; elevators: number; duplicate: boolean; blacklisted: boolean;
  /** أرقام عقود العميل الجديدة والقديمة مفصولة بمسافة (للبحث فقط، لا تُعرض) */
  contractNumbers: string;
};

// شبكة واحدة للرأس والصفوف على الشاشات الواسعة: العميل، أربعة أعداد، السهم
// شبكة واحدة للرأس والصفوف (٥ أعمدة: العميل، عقد، عرض، مصعد، السهم) فيقع كل رقم تحت عنوانه تماماً.
// الأعداد بعرض ثابت متقارب، والاسم يأخذ الباقي، والعرض الكلي محدود فلا تتباعد البيانات على الشاشات العريضة
const ROW_GRID = "md:grid md:w-full md:max-w-5xl md:mx-auto md:grid-cols-[minmax(300px,_1fr)_80px_80px_80px_40px] md:items-center md:gap-6";
// الصفر باهت ليبرز ما فيه قيمة
const countTone = (n: number) => (n ? "font-semibold text-foreground" : "font-normal text-muted-foreground/40");
// أعمدة الأعداد بترتيبها: عنوان العمود، والاسم المقروء لقارئات الشاشة (الرأس مخفي عنها)
const COUNTS = [
  { key: "contracts", head: "عقد", spoken: "عقود" },
  { key: "quotes", head: "عرض", spoken: "عروض أسعار" },
  { key: "elevators", head: "مصعد", spoken: "مصاعد" },
] as const;

/** قائمة العملاء: بحث فوري متسامح مع الإملاء العربي، وصف لكل عميل يفتح ملفه */
export function ClientsList({ clients, initialQuery, initialBlacklist }: { clients: ClientListRow[]; initialQuery: string; initialBlacklist: boolean }) {
  const [q, setQ] = useState(initialQuery);
  const [onlyBlacklist, setOnlyBlacklist] = useState(initialBlacklist);
  const deferred = useDeferredValue(q);
  const blacklistCount = clients.filter((c) => c.blacklisted).length;
  const shown = useMemo(() => {
    const base = onlyBlacklist ? clients.filter((c) => c.blacklisted) : clients;
    return deferred.trim() ? searchItems(base, deferred, (c) => [c.name, c.phone, c.contactPerson, c.address, c.vatNumber, c.contractNumbers], base.length) : base;
  }, [clients, deferred, onlyBlacklist]);
  // البحث والمرشّح يبقيان في الرابط ليُحفظا ويُشاركا، دون إعادة تحميل الصفحة
  useEffect(() => {
    const url = new URL(window.location.href);
    if (deferred.trim()) url.searchParams.set("q", deferred.trim()); else url.searchParams.delete("q");
    if (onlyBlacklist) url.searchParams.set("blacklist", "1"); else url.searchParams.delete("blacklist");
    window.history.replaceState(null, "", url);
  }, [deferred, onlyBlacklist]);
  const dups = clients.filter((c) => c.duplicate).length;
  const filtered = !!deferred.trim() || onlyBlacklist;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <SearchBar className="min-w-[12rem]" label="بحث في العملاء" placeholder="ابحث بالاسم أو الجوال أو رقم العقد" value={q} onChange={setQ} />
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={onlyBlacklist ? "تصفية العملاء (مفعّلة: القائمة السوداء)" : "تصفية العملاء"}
              className={`press-feedback relative flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors ${onlyBlacklist ? "bg-primary/10 text-primary hover:bg-primary/15" : "bg-secondary/50 text-foreground hover:bg-secondary data-[state=open]:bg-secondary"}`}>
              <SlidersHorizontal aria-hidden="true" className="size-5" strokeWidth={1.75} />
              {onlyBlacklist && <span aria-hidden="true" className="absolute top-2 end-2 size-2 rounded-full bg-primary ring-2 ring-white" />}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>تصفية</DropdownMenuLabel>
            <DropdownMenuCheckboxItem checked={onlyBlacklist} onCheckedChange={(v) => setOnlyBlacklist(v === true)}>
              <Ban />عرض القائمة السوداء<span className="ms-auto text-sm tabular-nums text-muted-foreground">{blacklistCount}</span>
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <AddClientDialog />
      </div>

      <p className="flex flex-wrap items-center gap-2 px-1 text-sm text-muted-foreground" aria-live="polite">
        {filtered ? `${shown.length} من ${clients.length} عميلاً` : `${clients.length} عميلاً`}
        {onlyBlacklist && (
          <button type="button" onClick={() => setOnlyBlacklist(false)}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full bg-red-50 px-3 text-xs font-semibold text-red-800 hover:bg-red-100">
            القائمة السوداء <span aria-hidden="true">×</span><span className="sr-only">، إلغاء المرشّح</span>
          </button>
        )}
      </p>

      {dups > 0 && !filtered && (
        <p className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {dups === 1 ? "سجل واحد" : `${dups} سجلات`} قد يكون مكرراً (اسم أو جوال متطابق). افتح السجل واستخدم «دمج».
        </p>
      )}

      {shown.length === 0 ? (
        <div className="flex flex-col items-center rounded-3xl bg-white px-4 py-12 text-center shadow-sm ring-1 ring-black/5">
          <Users aria-hidden="true" className="size-8 text-muted-foreground/60" strokeWidth={1.5} />
          <p className="mt-3 font-semibold">{clients.length === 0 ? "لا يوجد عملاء بعد" : onlyBlacklist && !deferred.trim() ? "لا يوجد عملاء في القائمة السوداء" : "لا نتائج مطابقة"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{clients.length === 0 ? "أضف عميلاً، أو أنشئ عقداً وسيُضاف عميله تلقائياً." : onlyBlacklist && !deferred.trim() ? "يحظر المدير العميل من ملفه عند الحاجة." : "جرّب كلمة أقصر."}</p>
        </div>
      ) : (
        <div className="overflow-clip rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
          {/* overflow-clip لا overflow-hidden: الثاني يجعل البطاقة حاوية تمرير فلا يلتصق الرأس بالصفحة */}
          {/* رأس هادئ على الشاشات الواسعة بنفس شبكة الصفوف تماماً؛ خلية السهم الفارغة بعرض السهم حتى لا تنزاح الأعمدة.
              يلتصق تحت الشريط العلوي الثابت بمادة زجاجية، وفوق روابط واتساب (z-10) في الصفوف */}
          <div aria-hidden="true" className={`${ROW_GRID} sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-20 hidden border-b border-border/40 bg-white/90 px-5 pt-4 pb-3 mb-2 text-xs font-medium text-muted-foreground backdrop-blur-md`}>
            <div className="text-start">العميل</div>
            {COUNTS.map((k) => <div key={k.key} className="text-center">{k.head}</div>)}
            <div />
          </div>
          <ul className="divide-y divide-border/40">
            {shown.map((c) => (
              <li key={c.id} className={`${ROW_GRID} relative flex cursor-pointer items-center gap-4 px-5 py-3 transition-colors hover:bg-muted/50 has-[a:focus-visible]:bg-muted/50`}>
                <div className="min-w-0 flex-1">
                  <p className="flex min-w-0 items-center gap-2">
                    {/* الرابط يغطي الصف كله */}
                    <a href={`/clients/${c.id}`} className="truncate text-base font-bold text-foreground outline-none after:absolute after:inset-0 after:content-['']">{c.name}</a>
                    {c.blacklisted && <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">قائمة سوداء</span>}
                    {c.duplicate && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">مكرر محتمل</span>}
                  </p>
                  <Contact phone={c.phone} name={c.name} />
                  {/* على الجوال بلا رأس أعمدة: الأعداد بأسمائها في سطر تحت الاسم */}
                  <p className="mt-1.5 flex flex-wrap gap-x-4 text-xs text-muted-foreground md:hidden">
                    {COUNTS.map((k) => <span key={k.key}><span className={`tabular-nums ${countTone(c[k.key])}`}>{c[k.key]}</span> {k.head}</span>)}
                  </p>
                </div>
                {COUNTS.map((k) => (
                  <div key={k.key} className={`hidden text-center text-sm tabular-nums md:block ${countTone(c[k.key])}`}>
                    {c[k.key]}<span className="sr-only"> {k.spoken}</span>
                  </div>
                ))}
                <ChevronLeft aria-hidden="true" className="size-4 shrink-0 text-muted-foreground md:justify-self-end" />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** الجوال السعودي الصالح رابط محادثة واتساب فوق رابط الصف؛ غيره نص عادي */
function Contact({ phone, name }: { phone: string; name: string }) {
  const line = "flex items-center gap-1.5 text-sm text-muted-foreground";
  // حقل بلا أرقام (مثل «------») كأنه فارغ
  if (!/\d/.test(phone)) return <p className={`${line} text-muted-foreground/60`}>بلا جوال</p>;
  const wa = waNumber(phone);
  const shown = <bdi dir="ltr" className="tabular-nums">{phoneDisplay(phone)}</bdi>;
  if (!wa) return <p className={line}><Phone aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />{shown}</p>;
  return (
    <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={`محادثة واتساب مع ${name}: ${phoneDisplay(phone)}`}
      className={`${line} relative z-10 -ms-1 w-fit rounded-md px-1 py-0.5 transition-colors hover:text-green-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary`}>
      <Phone aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.75} />
      {shown}
    </a>
  );
}

function AddClientDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", phone: "", contactPerson: "", address: "", email: "", vatNumber: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }));
  const lbl = "mb-1.5 block text-sm font-medium";
  const opt = <span className="text-xs font-normal text-muted-foreground">(اختياري)</span>;

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/clients", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّرت الإضافة");
      router.push(`/clients/${j.id}`);
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) { setOpen(o); if (o) { setErr(null); setF({ name: "", phone: "", contactPerson: "", address: "", email: "", vatNumber: "" }); } } }}>
      <DialogTrigger asChild>
        <Button size="action"><Plus data-icon="inline-start" />إضافة عميل</Button>
      </DialogTrigger>
      <DialogContent dir="rtl" className="max-h-[90dvh] rounded-3xl sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">إضافة عميل</DialogTitle>
          <DialogDescription>يظهر في قائمة العملاء عند إنشاء العقود وعروض الأسعار.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogBody className="-mx-1 space-y-4 px-1 pb-1">
            <div><label className={lbl} htmlFor="nc-name">اسم العميل</label><input id="nc-name" required autoComplete="off" placeholder="مثال: شركة … أو السيد …" className={fieldClassName} value={f.name} onChange={set("name")} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lbl} htmlFor="nc-phone">الجوال {opt}</label><input id="nc-phone" type="tel" inputMode="tel" dir="ltr" placeholder="05XXXXXXXX" className={`${fieldClassName} text-right`} value={f.phone} onChange={set("phone")} /></div>
              <div><label className={lbl} htmlFor="nc-contact">جهة الاتصال {opt}</label><input id="nc-contact" autoComplete="off" className={fieldClassName} value={f.contactPerson} onChange={set("contactPerson")} /></div>
            </div>
            <div><label className={lbl} htmlFor="nc-address">العنوان {opt}</label><input id="nc-address" className={fieldClassName} value={f.address} onChange={set("address")} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className={lbl} htmlFor="nc-email">البريد {opt}</label><input id="nc-email" type="email" dir="ltr" className={`${fieldClassName} text-right`} value={f.email} onChange={set("email")} /></div>
              <div><label className={lbl} htmlFor="nc-vat">الرقم الضريبي {opt}</label><input id="nc-vat" dir="ltr" inputMode="numeric" className={`${fieldClassName} text-right`} value={f.vatNumber} onChange={set("vatNumber")} /></div>
            </div>
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <DialogFooter className="sm:flex-col">
            <Button type="submit" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-bold">{busy ? "جارٍ الإضافة…" : "إضافة العميل"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
