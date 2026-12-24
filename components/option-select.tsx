"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { OPTION_MAX_LEN, normalizeOption } from "@/lib/options-defaults";

const ADD = "__add__";
const selectCls = "h-9 w-full rounded-md border bg-transparent px-3 text-sm";

/**
 * قائمة منسدلة. إن مُرّر onAdd ظهر آخرها خيار «+ إضافة …» يفتح حقلاً لإدخال خيار جديد وحفظه.
 * قيمة قديمة ليست ضمن الخيارات (عقد سابق نصه حر) تبقى ظاهرة ومختارة بدل أن تُفقد.
 */
export function OptionSelect({ id, value, options, onChange, onAdd, addLabel, placeholder = "اختر", selectClassName = selectCls }: {
  id: string; value: string; options: string[]; onChange: (v: string) => void;
  onAdd?: (v: string) => Promise<string>; addLabel?: string; placeholder?: string; selectClassName?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const list = value && !options.includes(value) ? [...options, value] : options;

  async function submit() {
    const v = normalizeOption(text);
    if (!v) { setErr("اكتب القيمة أولاً"); return; }
    if (!onAdd) return;
    setBusy(true); setErr(null);
    try { onChange(await onAdd(v)); setAdding(false); setText(""); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <div>
      <select id={id} className={selectClassName} value={adding ? ADD : value}
        onChange={(e) => { if (e.target.value === ADD) { setAdding(true); setErr(null); } else { setAdding(false); onChange(e.target.value); } }}>
        <option value="">— {placeholder} —</option>
        {list.map((o) => <option key={o} value={o}>{o}</option>)}
        {onAdd && <option value={ADD}>＋ {addLabel ?? "إضافة جديد"}</option>}
      </select>
      {adding && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <Input autoFocus className="min-w-0 flex-1" maxLength={OPTION_MAX_LEN} value={text} placeholder={addLabel}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } }} />
          <Button type="button" size="sm" disabled={busy} onClick={() => void submit()}>{busy ? "..." : "إضافة"}</Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setAdding(false); setText(""); setErr(null); }}>إلغاء</Button>
          {err && <p className="w-full text-xs text-red-600">{err}</p>}
        </div>
      )}
    </div>
  );
}
