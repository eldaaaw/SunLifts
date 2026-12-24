"use client";
import { useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import type { UseFormRegisterReturn } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { OPTION_MAX_LEN, normalizeOption } from "@/lib/options-defaults";
import { normalizeAr } from "@/lib/arabic-search";
import { Suggest } from "./suggest";

type Row = { value: string; add?: boolean };

/**
 * قائمة منسدلة قابلة للبحث مع إضافة فورية (Creatable Select):
 *  - التركيز يفتح القائمة كاملة، والكتابة تصفّيها (متسامحة مع الهمزات والتشكيل).
 *  - نص غير موجود يظهر آخر القائمة «＋ إضافة «…»»: يُحفظ في الخيارات المشتركة فيراه كل الموظفين.
 *  - يبقى الحقل نصاً حراً مسجّلاً في النموذج، فقيمة قديمة ليست في القائمة لا تضيع.
 */
export function CreatableField({ id, value, options, reg, onPick, onAdd, placeholder, addNoun, invalid }: {
  id: string; value: string; options: string[]; reg: UseFormRegisterReturn;
  onPick: (v: string) => void; onAdd: (v: string) => Promise<string>;
  placeholder?: string; addNoun: string; invalid?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const typed = normalizeOption(value ?? "");
  const exists = options.some((o) => normalizeAr(o) === normalizeAr(typed));
  const append: Row | null = typed && !exists && typed.length <= OPTION_MAX_LEN ? { value: typed, add: true } : null;

  async function pick(r: Row) {
    setErr(null);
    if (!r.add) { onPick(r.value); return; }
    setBusy(true);
    try { onPick(await onAdd(r.value)); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <Suggest<Row> items={options.map((o) => ({ value: o }))} query={exists ? "" : value ?? ""} browse append={append} autoFirst
        keyOf={(r) => (r.add ? `+${r.value}` : r.value)} texts={(r) => [r.value]}
        onPick={(r) => void pick(r)}
        renderItem={(r) => r.add
          ? <span className="flex items-center gap-1.5 font-medium text-primary"><Plus aria-hidden="true" className="size-4" />إضافة «{r.value}» إلى {addNoun}</span>
          : <span>{r.value}</span>}>
        {(bind) => (
          <div className="relative">
            <Input id={id} placeholder={placeholder} aria-invalid={invalid || undefined} aria-busy={busy || undefined} className="pe-9" {...bind(reg)} />
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          </div>
        )}
      </Suggest>
      {err && <p role="alert" className="mt-1.5 text-xs text-red-600">{err}</p>}
    </div>
  );
}
