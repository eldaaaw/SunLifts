"use client";
import { useState } from "react";
import { FileDown } from "lucide-react";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter, DialogClose } from "./ui/dialog";
import { btn, ui } from "./archive-ui";
import { REPORT_OPTIONS, type ReportKindKey } from "@/lib/report-options";
import { fileNameFromHeader } from "@/lib/file-name";

/**
 * زر «تحميل التقرير» + نافذة منبثقة لاختيار محتوى التقرير بالخانات (ملخص / مفصل / شامل أو اختيار حر).
 * يحمل مرشحات الصفحة الحالية (baseQuery) فيطابق التقرير ما تراه على الشاشة.
 * sections: الأقسام المسموحة لهذا المستخدم (allowedSections على الخادم)؛ غيرها لا يظهر ولا تختاره الأنماط الجاهزة.
 * هذا للعرض فقط: مسار الـ API يحذف القسم غير المسموح من الرابط مهما أُرسل.
 */
export function ReportDialog({ kind, baseQuery = "", label = "تحميل تقرير PDF", scopeNote, agents, sections, triggerClassName, icon = false, open: openProp, onOpenChange, trigger = true }: {
  kind: ReportKindKey; baseQuery?: string; label?: string; scopeNote?: string; agents?: { id: string; name: string }[]; sections?: string[]; triggerClassName?: string; icon?: boolean;
  /** فتح من خارج النافذة (مثل قائمة «المزيد» على الجوال) بلا زرها الخاص: trigger={false} مع open وonOpenChange */
  open?: boolean; onOpenChange?: (open: boolean) => void; trigger?: boolean;
}) {
  const base = REPORT_OPTIONS[kind];
  const allowed = (k: string) => !sections || sections.includes(k);
  // الأنماط مقصورة على المسموح؛ ويُحذف نمط صار فارغاً أو مطابقاً لنمط قبله (مثلاً «ملخص» و«مفصل» لمن يرى الرسوم وحدها)
  const presets = base.presets
    .map((p) => ({ ...p, sec: p.sec.filter(allowed) }))
    .filter((p, i, all) => p.sec.length > 0 && !all.slice(0, i).some((q) => q.sec.join() === p.sec.join() && q.col.join() === p.col.join()));
  // عمود المندوب ومرشحه لمن يملك صلاحية رؤية المناديب فقط (يُمرَّر agents)
  const o = { ...base, sections: base.sections.filter((s) => allowed(s.key)), presets, columns: base.columns.filter((c) => c.key !== "agent" || agents) };
  const groups = base.filters ?? [];
  const [fsel, setFsel] = useState<Record<string, Set<string>>>(() => Object.fromEntries(groups.map((g) => [g.param, new Set(g.opts.map((x) => x.key))])));
  const [agent, setAgent] = useState("");
  const [innerOpen, setInnerOpen] = useState(false);
  const open = openProp ?? innerOpen;
  const setOpen = onOpenChange ?? setInnerOpen;
  const preset = (i: number) => ({ sec: new Set(o.presets[i]?.sec), col: new Set(o.presets[i]?.col) });
  // البداية «مفصل» إن بقي، وإلا أوسع نمط متاح
  const mid = presets.findIndex((p) => p.label === base.presets[1]?.label);
  const start = mid >= 0 ? mid : presets.length - 1;
  const [sec, setSec] = useState<Set<string>>(() => preset(start).sec);
  const [col, setCol] = useState<Set<string>>(() => preset(start).col);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, k: string) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); setter(n); };
  const showCols = o.columns.length > 0 && sec.has(o.columnsFor ?? "list");
  const showFilters = groups.length > 0 && showCols && col.has("status");
  const filtersEmpty = showFilters && groups.some((g) => fsel[g.param].size === 0);
  const toggleF = (param: string, k: string) => { const n = new Set(fsel[param]); if (n.has(k)) n.delete(k); else n.add(k); setFsel({ ...fsel, [param]: n }); };
  const isPreset = (i: number) => { const p = preset(i); return p.sec.size === sec.size && [...p.sec].every((x) => sec.has(x)) && (!showCols || (p.col.size === col.size && [...p.col].every((x) => col.has(x)))); };

  if (o.sections.length === 0) return null;     // لا قسم مسموحاً: لا زر أصلاً

  async function generate() {
    setBusy(true); setErr(null);
    try {
      const qs = new URLSearchParams(baseQuery);
      qs.set("sec", [...sec].join(","));
      const cols = [...col].filter((k) => o.columns.some((c) => c.key === k));        // لا نرسل عموداً مخفياً (المندوب بلا صلاحية)
      if (showCols) qs.set("col", cols.length ? cols.join(",") : "none"); else qs.delete("col");   // none = بلا أعمدة اختيارية
      for (const g of groups) {
        const v = fsel[g.param];
        if (showFilters && v.size < g.opts.length) qs.set(g.param, [...v].join(",")); else qs.delete(g.param);
      }
      if (agents && agent) qs.set("agent", agent);
      const res = await fetch(`/api/reports/${kind}?${qs}`);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "تعذّر إنشاء التقرير");
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileNameFromHeader(res.headers.get("Content-Disposition"), `report-${kind}.pdf`);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setOpen(false);
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) { setOpen(next); if (next) setErr(null); } }}>
      {trigger && <DialogTrigger asChild><button type="button" className={triggerClassName ?? btn.secondary}>{icon && <FileDown aria-hidden className="size-4" />}{label}</button></DialogTrigger>}
      <DialogContent dir="rtl" className="sm:max-w-lg" closeDisabled={busy}>
        <DialogHeader>
          <DialogTitle className="text-lg font-bold">{o.title}</DialogTitle>
          <DialogDescription>اختر ما يظهر في التقرير.{scopeNote ? ` ${scopeNote}` : ""}</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="أنماط جاهزة">
            {o.presets.map((p, i) => (
              <button key={p.label} type="button" title={p.hint} aria-pressed={isPreset(i)} onClick={() => { setSec(new Set(p.sec)); setCol(new Set(p.col)); }}
                className={isPreset(i) ? btn.primary : btn.secondary}>{p.label}</button>
            ))}
          </div>

          <fieldset className="space-y-1">
            <legend className="mb-1 text-sm font-bold">الأقسام</legend>
            {o.sections.map((s) => (
              <label key={s.key} className="flex items-start gap-2 py-0.5 text-sm">
                <input type="checkbox" className="mt-1" checked={sec.has(s.key)} onChange={() => toggle(sec, setSec, s.key)} />
                <span>{s.label}</span>
              </label>
            ))}
          </fieldset>

          {showCols && (
            <fieldset className="space-y-1">
              <legend className="mb-1 text-sm font-bold">أعمدة القائمة <span className="font-normal text-[var(--brand-muted)]">(الرقم والعميل دائماً)</span></legend>
              {o.columns.map((c) => (
                <label key={c.key} className="flex items-start gap-2 py-0.5 text-sm">
                  <input type="checkbox" className="mt-1" checked={col.has(c.key)} onChange={() => toggle(col, setCol, c.key)} />
                  <span>{c.label}</span>
                </label>
              ))}
            </fieldset>
          )}

          {showFilters && (
            <fieldset className="space-y-3 rounded-md border border-[var(--brand-border)] p-3">
              <legend className="px-1 text-sm font-bold">اشمل في التقرير الحالات التالية فقط</legend>
              {groups.map((g) => (
                <div key={g.param}>
                  <p className="mb-1 text-xs font-semibold text-[var(--brand-muted)]">{g.label}</p>
                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                    {g.opts.map((x) => (
                      <label key={x.key} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={fsel[g.param].has(x.key)} onChange={() => toggleF(g.param, x.key)} />
                        <span>{x.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
              {filtersEmpty && <p role="alert" className="text-sm text-red-700">اختر حالة واحدة على الأقل في كل مجموعة.</p>}
            </fieldset>
          )}

          {base.agentFilter && agents && agents.length > 0 && (
            <div>
              <label htmlFor={`rag-${kind}`} className="mb-1 block text-sm font-bold">المندوب</label>
              <select id={`rag-${kind}`} className={ui.field} value={agent} onChange={(e) => setAgent(e.target.value)}>
                <option value="">كل المناديب</option>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          )}

          {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
        </DialogBody>
        <DialogFooter>
          {busy && <span role="status" className="text-sm text-[var(--brand-muted)]">جارٍ تجهيز التقرير…</span>}
          <DialogClose asChild><button type="button" className={`${btn.secondary} min-h-[44px]`} disabled={busy}>إغلاق</button></DialogClose>
          <button type="button" className={btn.primary} disabled={busy || sec.size === 0 || filtersEmpty} onClick={generate}>إنشاء التقرير</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
