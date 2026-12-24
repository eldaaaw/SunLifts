"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fieldClassName, neutralFieldClassName } from "@/components/ui/field";
import { bankGaps, gapsText, identityGaps, type CompanyProfile } from "@/lib/company-identity";

/**
 * «بيانات المنشأة» (الإدارة، للمدير فقط): الهوية والتواصل والمفوض بالتوقيع وبيانات البنك والترقيم.
 * كل ما يُطبع باسم المنشأة يأتي من هنا. تغيير بيانات البنك يتطلب كلمة مرورك (تُطبع في خطاب المطالبة المالية).
 */
type Form = Omit<CompanyProfile, "vatRate" | "configuredAt">;
type FieldDef = { k: keyof Form; label: string; ltr?: boolean; hint?: string; max?: number; wide?: boolean; placeholder?: string };
const BANK: (keyof Form)[] = ["bankBeneficiary", "bankName", "bankIban"];

const GROUPS: { title: string; note?: string; fields: FieldDef[] }[] = [
  { title: "الهوية النظامية", note: "مطلوبة لاعتماد العقود والعروض وإصدار الورق الرسمي.", fields: [
    { k: "companyName", label: "اسم المنشأة", hint: "كما يظهر في العقد والخطابات، مثل: شركة … للمصاعد", max: 200, wide: true },
    { k: "taxLegalName", label: "الاسم النظامي", hint: "كما في شهادة التسجيل الضريبي (يظهر في عرض السعر)", max: 200, wide: true },
    { k: "vatNumber", label: "الرقم الضريبي", ltr: true, hint: "15 رقماً يبدأ بـ 3 وينتهي بـ 3", placeholder: "3XXXXXXXXXXXXX3" },
    { k: "crNumber", label: "رقم السجل التجاري", ltr: true, hint: "10 أرقام" },
  ] },
  { title: "العنوان والتواصل", fields: [
    { k: "address", label: "العنوان", max: 300, wide: true },
    { k: "hqText", label: "نص المقر في العقد", hint: "يُكمل عبارة «ومقرها …» في العقد", max: 500, wide: true },
    { k: "postalCode", label: "الرمز البريدي", ltr: true, max: 20 },
    { k: "phone", label: "الهاتف", ltr: true, hint: "رقم الطوارئ على ستيكر المصعد أيضاً", max: 30 },
    { k: "email", label: "البريد الإلكتروني", ltr: true, hint: "رابط «الدعم الفني» في التذييل", max: 200 },
  ] },
  { title: "المفوض بالتوقيع", fields: [
    { k: "signerName", label: "الاسم", max: 100 }, { k: "signerTitle", label: "الصفة", max: 100 }, { k: "signerPhone", label: "الجوال", ltr: true, max: 30 },
  ] },
  { title: "الحساب البنكي", note: "يُطبع في خطاب المطالبة المالية. تغييره يتطلب كلمة مرورك.", fields: [
    { k: "bankBeneficiary", label: "اسم المستفيد", max: 200, wide: true }, { k: "bankName", label: "البنك", max: 100 },
    { k: "bankIban", label: "رقم الآيبان", ltr: true, hint: "آيبان سعودي: SA و22 خانة", placeholder: "SA…" },
  ] },
  { title: "الترقيم", fields: [
    { k: "quotePrefix", label: "بادئة عروض الأسعار", ltr: true, hint: "مثل QUO ⇐ QUO-2026-0001" },
    { k: "contractPrefix", label: "بادئة العقود القديمة", ltr: true, hint: "للتعرف على أرقام العقود المستوردة فقط" },
  ] },
];

export function CompanySettingsForm({ initial }: { initial: CompanyProfile }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [f, setF] = useState<Form>(initial);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const bankChanged = BANK.some((k) => f[k].trim() !== saved[k]);
  const idGaps = identityGaps(saved);
  const gaps = [...idGaps, ...bankGaps(saved)];
  const blocked = idGaps.length ? "حتى يكتمل يُرفض اعتماد العقود والعروض وإصدار الخطابات الرسمية." : "حتى تكتمل تتوقف خطابات المطالبة المالية.";
  const dirty = (Object.keys(f) as (keyof Form)[]).some((k) => f[k] !== saved[k]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/admin/company", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, password: bankChanged ? password : undefined }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر الحفظ");
      setSaved(j.profile); setF(j.profile); setPassword("");
      toast.success("حُفظت بيانات المنشأة"); router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="space-y-6 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 md:p-6" aria-describedby="co-status">
      <p id="co-status" role="status" className={`rounded-2xl px-4 py-3 text-sm ${gaps.length ? "bg-amber-50 text-amber-950 ring-1 ring-amber-200" : "bg-green-50 text-green-900 ring-1 ring-green-200"}`}>
        {gaps.length ? <>ناقص: <b>{gapsText(gaps)}</b>. {blocked}</> : "بيانات المنشأة مكتملة."}
      </p>
      {GROUPS.map((g) => (
        <fieldset key={g.title} className="space-y-3">
          <legend className="text-base font-bold">{g.title}</legend>
          {g.note && <p className="text-xs text-muted-foreground">{g.note}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {g.fields.map((d) => (
              <div key={d.k} className={d.wide ? "sm:col-span-2" : undefined}>
                <label htmlFor={`co-${d.k}`} className="mb-1 block text-sm font-medium">{d.label}</label>
                <input id={`co-${d.k}`} className={`${fieldClassName}${d.ltr ? " text-right tabular-nums" : ""}`} dir={d.ltr ? "ltr" : undefined}
                  maxLength={d.max ?? 40} value={f[d.k]} placeholder={d.placeholder} aria-describedby={d.hint ? `co-${d.k}-h` : undefined}
                  onChange={(e) => setF((x) => ({ ...x, [d.k]: e.target.value }))} />
                {d.hint && <p id={`co-${d.k}-h`} className="mt-1 text-xs text-muted-foreground">{d.hint}</p>}
              </div>
            ))}
          </div>
        </fieldset>
      ))}
      {bankChanged && (
        <div>
          <label htmlFor="co-pw" className="mb-1 block text-sm font-medium">كلمة مرورك لتأكيد تغيير الحساب البنكي</label>
          <input id="co-pw" type="password" autoComplete="current-password" required className={neutralFieldClassName} value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-end gap-3">
        {err && <p role="alert" className="me-auto text-sm text-red-700">{err}</p>}
        <Button type="submit" disabled={busy || !dirty}>{busy ? "جارٍ الحفظ…" : "حفظ بيانات المنشأة"}</Button>
      </div>
    </form>
  );
}
