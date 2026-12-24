"use client";

import { Check, Minus } from "lucide-react";
import { cn } from "cn";
import { ACTION_LABEL, ACTIONS, MATRIX, type Action, type MatrixRow, type Perm } from "@/lib/permissions";

/**
 * مصفوفة الصلاحيات: الأقسام صفوفاً والإجراءات (عرض، إنشاء، تعديل، حذف، تصدير، اعتماد) أعمدة.
 * الخانات المتجاورة التي يحكمها مفتاح واحد تُدمج في خانة واحدة (مثل «إنشاء · تعديل · حذف» للعملاء).
 * عنوان العمود يبدّل الإجراء في كل الأقسام، واسم القسم يبدّل صفه كاملاً. الشاشة الضيقة: بطاقة لكل قسم.
 */
type Props = { perms: string[]; locked: boolean; disabled: boolean; onToggle: (k: string, on: boolean) => void; onSet: (keys: string[], on: boolean) => void };

/** خانات الصف بعد دمج المتجاور المتطابق: [المفتاح، الإجراءات التي يغطيها] */
function segments(r: MatrixRow): { perm: Perm | null; actions: Action[] }[] {
  const out: { perm: Perm | null; actions: Action[] }[] = [];
  for (const a of ACTIONS) {
    const p = r.cells[a] ?? null;
    const last = out[out.length - 1];
    if (last && p && last.perm === p) last.actions.push(a);
    else out.push({ perm: p, actions: [a] });
  }
  return out;
}
const rowKeys = (r: MatrixRow) => [...new Set(Object.values(r.cells).filter(Boolean) as string[])];
const SECTIONS = [...new Set(MATRIX.map((r) => r.section))];

function Box({ on, partial, disabled, label, onClick, size = "md" }: { on: boolean; partial?: boolean; disabled: boolean; label: string; onClick: () => void; size?: "md" | "sm" }) {
  return (
    <button type="button" role="checkbox" aria-checked={partial ? "mixed" : on} aria-label={label} title={label} disabled={disabled} onClick={onClick}
      className={cn("press-feedback inline-flex shrink-0 items-center justify-center rounded-md border-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed",
        size === "md" ? "size-6" : "size-5",
        on || partial ? "border-primary bg-primary text-primary-foreground" : "border-slate-300 bg-white hover:border-primary/60",
        disabled && (on ? "opacity-60" : "opacity-40"))}>
      {partial ? <Minus aria-hidden="true" className="size-3.5" strokeWidth={3} /> : on && <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />}
    </button>
  );
}

export function PermissionMatrix({ perms, locked, disabled, onToggle, onSet }: Props) {
  const has = (k: string) => locked || perms.includes(k);
  const off = locked || disabled;
  const colKeys = (a: Action) => [...new Set(MATRIX.map((r) => r.cells[a]).filter(Boolean) as string[])];
  const allOn = (keys: string[]) => keys.length > 0 && keys.every(has);
  const someOn = (keys: string[]) => keys.some(has);

  return (
    <section aria-labelledby="matrix-title" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2 px-2">
        <h3 id="matrix-title" className="text-sm font-bold text-muted-foreground">مصفوفة الصلاحيات</h3>
        <p className="text-xs text-muted-foreground">تشغيل أي إجراء يشغّل «عرض» القسم تلقائياً، وإيقاف «عرض» يوقف إجراءاته.</p>
      </div>

      {/* الشاشة الواسعة: جدول */}
      <div className="hidden overflow-hidden rounded-2xl border border-border bg-card shadow-sm md:block">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-[1] bg-slate-50">
            <tr>
              <th scope="col" className="px-4 py-3 text-start text-xs font-semibold text-muted-foreground">القسم</th>
              {ACTIONS.map((a) => {
                const keys = colKeys(a);
                return (
                  <th key={a} scope="col" className="w-[11%] px-1 py-2.5 text-center">
                    <span className="flex flex-col items-center gap-1.5">
                      <span className="text-xs font-semibold text-foreground">{ACTION_LABEL[a]}</span>
                      <Box size="sm" on={allOn(keys)} partial={!allOn(keys) && someOn(keys)} disabled={off} label={`${ACTION_LABEL[a]}: كل الأقسام`} onClick={() => onSet(keys, !allOn(keys))} />
                    </span>
                  </th>
                );
              })}
            </tr>
          </thead>
          {SECTIONS.map((sec) => (
            <tbody key={sec} className="border-t border-border">
              <tr><th colSpan={7} scope="colgroup" className="bg-white px-4 pt-4 pb-1 text-start text-xs font-bold text-primary">{sec}</th></tr>
              {MATRIX.filter((r) => r.section === sec).map((r) => {
                const keys = rowKeys(r);
                return (
                  <tr key={r.key} className="border-t border-slate-100 align-middle first:border-0 hover:bg-slate-50/50">
                    <th scope="row" className="px-4 py-3 text-start font-normal">
                      <span className="flex items-start gap-2.5">
                        <Box size="sm" on={allOn(keys)} partial={!allOn(keys) && someOn(keys)} disabled={off} label={`${r.label}: كل الإجراءات`} onClick={() => onSet(keys, !allOn(keys))} />
                        <span className="min-w-0">
                          <span className="block font-semibold text-foreground">{r.label}</span>
                          {r.hint && <span className="mt-0.5 block text-xs text-muted-foreground">{r.hint}</span>}
                          {r.extras && (
                            <span className="mt-2 flex flex-wrap gap-1.5">
                              {r.extras.map((x) => (
                                <label key={x.perm} className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2 py-1 text-xs", has(x.perm) ? "border-primary/30 bg-primary/5 text-primary" : "border-border text-muted-foreground", off && "cursor-not-allowed")}>
                                  <input type="checkbox" className="size-3.5 accent-[var(--color-primary)]" checked={has(x.perm)} disabled={off} onChange={(e) => onToggle(x.perm, e.target.checked)} />
                                  {x.label}
                                </label>
                              ))}
                            </span>
                          )}
                        </span>
                      </span>
                    </th>
                    {segments(r).map((s) => (
                      <td key={s.actions[0]} colSpan={s.actions.length} className="px-1 py-3 text-center">
                        {s.perm ? (
                          <span className={cn("inline-flex items-center justify-center gap-2", s.actions.length > 1 && "w-[calc(100%-0.5rem)] rounded-full bg-slate-100/80 py-1.5")}>
                            <Box on={has(s.perm)} disabled={off} label={`${r.label}: ${s.actions.map((a) => ACTION_LABEL[a]).join(" و")}`} onClick={() => onToggle(s.perm!, !has(s.perm!))} />
                            {s.actions.length > 1 && <span className="text-[11px] text-muted-foreground">{s.actions.map((a) => ACTION_LABEL[a]).join(" · ")}</span>}
                          </span>
                        ) : <span aria-label="لا ينطبق" className="text-slate-300">—</span>}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>

      {/* الجوال: بطاقة لكل قسم، وإجراءاته حبّات */}
      <div className="space-y-4 md:hidden">
        {SECTIONS.map((sec) => (
          <div key={sec}>
            <h4 className="mb-2 px-2 text-xs font-bold text-primary">{sec}</h4>
            <ul className="space-y-2">
              {MATRIX.filter((r) => r.section === sec).map((r) => {
                const keys = rowKeys(r);
                return (
                  <li key={r.key} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block font-semibold">{r.label}</span>
                        {r.hint && <span className="mt-0.5 block text-xs text-muted-foreground">{r.hint}</span>}
                      </span>
                      <Box on={allOn(keys)} partial={!allOn(keys) && someOn(keys)} disabled={off} label={`${r.label}: كل الإجراءات`} onClick={() => onSet(keys, !allOn(keys))} />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {segments(r).filter((s) => s.perm).map((s) => (
                        <button key={s.actions[0]} type="button" role="checkbox" aria-checked={has(s.perm!)} disabled={off} onClick={() => onToggle(s.perm!, !has(s.perm!))}
                          className={cn("press-feedback inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed",
                            has(s.perm!) ? "border-primary bg-primary text-primary-foreground" : "border-border bg-white text-foreground")}>
                          {has(s.perm!) && <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />}
                          {s.actions.map((a) => ACTION_LABEL[a]).join(" · ")}
                        </button>
                      ))}
                      {r.extras?.map((x) => (
                        <button key={x.perm} type="button" role="checkbox" aria-checked={has(x.perm)} disabled={off} onClick={() => onToggle(x.perm, !has(x.perm))}
                          className={cn("press-feedback inline-flex min-h-9 items-center gap-1.5 rounded-full border border-dashed px-3 text-sm transition-colors disabled:cursor-not-allowed",
                            has(x.perm) ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground")}>
                          {has(x.perm) && <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />}{x.label}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
