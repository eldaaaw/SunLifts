"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Building2, Check, FileText, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fieldClassName } from "@/components/ui/field";
import type { Building, ContractSource, Elevator } from "@/lib/assets";
import { ElevatorSerial } from "./elevator-serial";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}
/** «اسم المبنى - الموقع»، أو الموقع وحده */
const buildingTitle = (b: Pick<Building, "label" | "name">) => (b.label ? `${b.label} - ${b.name}` : b.name);
const elevatorsCount = (n: number) => (n === 0 ? "بلا مصاعد" : n === 1 ? "مصعد واحد" : n === 2 ? "مصعدان" : n <= 10 ? `${n} مصاعد` : `${n} مصعداً`);

type Editing =
  | { kind: "building"; building?: Building }
  | { kind: "elevator"; buildingId: string; buildingName: string; elevator?: Elevator };

/**
 * أصول العميل: مبانيه ومصاعد كل مبنى. العقد يشمل المبنى كله، فبجوار اسم المبنى رقم عقده الفعّال (أو «بدون عقد فعال»)،
 * ولكل مصعد عدد بلاغاته. الحذف يرفضه الخادم برسالة إن كان على المبنى/المصعد ما يشير إليه.
 */
export function ClientAssets({ clientId, buildings, sources = [] }: { clientId: string; buildings: Building[]; sources?: ContractSource[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const total = buildings.reduce((t, b) => t + b.elevators.length, 0);

  async function remove(url: string, id: string, label: string) {
    if (!window.confirm(`حذف ${label}؟`)) return;
    setBusy(id);
    try { await call(url, "DELETE"); toast.success("تم الحذف"); router.refresh(); }
    catch (x) { toast.error((x as Error).message); } finally { setBusy(null); }
  }
  const iconBtn = "press-feedback flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-50";

  return (
    <section aria-labelledby="assets-h" className="space-y-2">
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 id="assets-h" className="text-sm font-medium text-muted-foreground">المباني والمصاعد ({buildings.length} · {elevatorsCount(total)})</h2>
        <button type="button" onClick={() => setEditing({ kind: "building" })} className="press-feedback inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-sm font-semibold text-primary hover:bg-primary/5">
          <Plus className="size-4" />مبنى جديد
        </button>
      </div>

      {buildings.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-3xl bg-white px-4 py-8 text-center shadow-sm ring-1 ring-black/5">
          <Building2 aria-hidden="true" className="size-10 text-slate-200" strokeWidth={1.5} />
          <p className="text-sm text-muted-foreground">لا مبانٍ مسجلة. أضف مباني العميل ومصاعدها لربطها بالعقود والبلاغات.</p>
        </div>
      ) : buildings.map((b) => (
        <article key={b.id} className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
          <header className="flex items-center gap-3 border-b border-black/5 px-5 py-3">
            <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-600"><Building2 className="size-5" /></span>
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                {/* اسم المبنى بجوار الموقع: «شقق فواز الذهبي 2 - العزيزية» */}
                <h3 className="truncate font-semibold">{b.label ? <>{b.label} <span className="font-normal text-muted-foreground">-</span> {b.name}</> : b.name}</h3>
                {b.activeContract ? (
                  <a href={`/documents/${b.activeContract.docId}`} aria-label={`العقد الفعّال ${b.activeContract.serial ?? ""}`}
                    className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-200">
                    <bdi dir="ltr" className="tabular-nums">{b.activeContract.serial ?? "مسودة"}</bdi>
                  </a>
                ) : <span className="text-xs text-muted-foreground">بدون عقد فعال</span>}
              </div>
              <p className="truncate text-xs text-muted-foreground">{[b.address, elevatorsCount(b.elevators.length)].filter(Boolean).join(" · ")}</p>
            </div>
            <button type="button" aria-label={`تعديل ${buildingTitle(b)}`} className={iconBtn} onClick={() => setEditing({ kind: "building", building: b })}><Pencil className="size-4" /></button>
            {b.elevators.length === 0 && (
              <button type="button" aria-label={`حذف ${buildingTitle(b)}`} disabled={busy === b.id} className={cn(iconBtn, "hover:bg-red-50 hover:text-red-600")} onClick={() => void remove(`/api/buildings/${b.id}`, b.id, `المبنى «${buildingTitle(b)}»`)}><Trash2 className="size-4" /></button>
            )}
          </header>
          {b.conflicts.length > 1 && (
            // ربط قديم بالموقع وحده جمع مباني مختلفة: لا يُفصل تلقائياً (أرقام المصاعد قد تكون على الملصقات)
            <p role="note" className="flex items-start gap-2 border-b border-amber-100 bg-amber-50 px-5 py-2.5 text-xs leading-5 text-amber-800">
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <span>مصاعد هذا المبنى مربوطة بعقود بأسماء مبانٍ مختلفة: {b.conflicts.map((c, i) => <span key={c}>{i > 0 && "، "}«{c}»</span>)}.
                افصلها: أضف المبنى الآخر من «مبنى جديد»، ثم عدّل مصاعد كل عقد من صفحته («ربط مصاعد»).</span>
            </p>
          )}
          {b.elevators.length > 0 && (
            <ul className="divide-y divide-black/5">
              {b.elevators.map((e) => (
                <li key={e.id} className="flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-muted/40">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 text-sm font-medium">{e.name}<ElevatorSerial serial={e.serial} />
                      <span className="text-xs font-normal text-muted-foreground">{[e.type, e.floors && `${e.floors} أدوار`].filter(Boolean).join(" · ")}</span>
                    </p>
                    {e.tickets > 0 && <p className="mt-0.5 text-xs text-muted-foreground">{e.tickets} بلاغ</p>}
                  </div>
                  <button type="button" aria-label={`تعديل ${e.name}`} className={iconBtn} onClick={() => setEditing({ kind: "elevator", buildingId: b.id, buildingName: buildingTitle(b), elevator: e })}><Pencil className="size-4" /></button>
                  <button type="button" aria-label={`حذف ${e.name}`} disabled={busy === e.id} className={cn(iconBtn, "hover:bg-red-50 hover:text-red-600")} onClick={() => void remove(`/api/elevators/${e.id}`, e.id, `المصعد «${e.name}»`)}><Trash2 className="size-4" /></button>
                </li>
              ))}
            </ul>
          )}
          <div className="px-5 py-2">
            <button type="button" onClick={() => setEditing({ kind: "elevator", buildingId: b.id, buildingName: buildingTitle(b) })}
              className="press-feedback inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-sm font-semibold text-primary hover:bg-primary/5"><Plus className="size-4" />إضافة مصعد</button>
          </div>
        </article>
      ))}

      {editing && <AssetDialog clientId={clientId} editing={editing} sources={sources} onClose={() => setEditing(null)} />}
    </section>
  );
}

function AssetDialog({ clientId, editing, sources, onClose }: { clientId: string; editing: Editing; sources: ContractSource[]; onClose: () => void }) {
  const router = useRouter();
  const isBuilding = editing.kind === "building";
  const existing = isBuilding ? editing.building : editing.elevator;
  const [name, setName] = useState(existing?.name ?? "");
  const [label, setLabel] = useState(isBuilding ? editing.building?.label ?? "" : "");
  const [address, setAddress] = useState(isBuilding ? editing.building?.address ?? "" : "");
  const [type, setType] = useState(!isBuilding ? editing.elevator?.type ?? "" : "");
  const [floors, setFloors] = useState(!isBuilding && editing.elevator?.floors ? String(editing.elevator.floors) : "");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const lbl = "mb-1.5 block text-sm font-medium";
  // مبنى جديد: «من عقد» (يسحب الموقع وعدد المصاعد ونوعها من العقد ويربطها به) أو «يدوي»
  const available = sources.filter((s) => !s.linked);
  const fromContractMode = isBuilding && !existing && sources.length > 0;
  const [mode, setMode] = useState<"contract" | "manual">(fromContractMode && available.length > 0 ? "contract" : "manual");
  const [rootId, setRootId] = useState<string>(available[0]?.rootId ?? "");

  async function pullFromContract() {
    if (!rootId) return;
    setBusy(true); setErr(null);
    try {
      const j = await call(`/api/clients/${clientId}/buildings/from-contract`, "POST", { rootId });
      toast.success(`أُضيف المبنى و${elevatorsCount(j.elevators)} من العقد`); onClose(); router.refresh();
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      if (isBuilding) {
        const body = { label, name, address };
        await (editing.building ? call(`/api/buildings/${editing.building.id}`, "PATCH", body) : call(`/api/clients/${clientId}/buildings`, "POST", body));
      } else {
        const body = { name, type, floors: floors === "" ? null : Number(floors) };
        await (editing.elevator ? call(`/api/elevators/${editing.elevator.id}`, "PATCH", body) : call(`/api/buildings/${editing.buildingId}/elevators`, "POST", body));
      }
      toast.success(existing ? "حُفظت التعديلات" : isBuilding ? "أُضيف المبنى" : "أُضيف المصعد"); onClose(); router.refresh();
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">{isBuilding ? (existing ? "تعديل المبنى" : "مبنى جديد") : existing ? "تعديل المصعد" : "مصعد جديد"}</DialogTitle>
          <DialogDescription>{isBuilding ? "مبنى للعميل باسمه وموقعه، تُسجَّل فيه مصاعده." : `في «${editing.buildingName}».`}</DialogDescription>
        </DialogHeader>
        {fromContractMode && (
          <div role="tablist" aria-label="طريقة الإضافة" className="mx-6 mb-4 grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
            {([["contract", "من عقد"], ["manual", "يدوي"]] as const).map(([k, l]) => (
              <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setErr(null); }}
                className={cn("press-feedback min-h-9 rounded-lg text-sm font-semibold transition-colors", mode === k ? "bg-white text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>{l}</button>
            ))}
          </div>
        )}
        {fromContractMode && mode === "contract" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <DialogBody className="flex flex-col gap-3 px-6 pb-2">
              <p className="text-sm text-muted-foreground">اختر العقد: يُسجَّل المبنى باسمه وموقعه من العقد، وتُضاف مصاعده بعددها ونوعها وتُربط بالعقد تلقائياً.</p>
              <ul role="radiogroup" aria-label="العقد" className="space-y-2">
                {sources.map((s) => {
                  const on = rootId === s.rootId;
                  const missing = !s.location && !s.renews ? "بلا موقع" : !s.elevatorsCount ? "بلا عدد مصاعد" : "";
                  return (
                    <li key={s.rootId}>
                      <button type="button" role="radio" aria-checked={on} disabled={s.linked || busy} onClick={() => { setRootId(s.rootId); setErr(null); }}
                        className={cn("flex w-full items-start gap-3 rounded-2xl border p-3.5 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                          on ? "border-primary bg-primary/5 ring-1 ring-primary/30" : "border-border hover:bg-secondary/60")}>
                        <span aria-hidden="true" className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full", on ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground")}>
                          {on ? <Check className="size-4" /> : <FileText className="size-4" />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <bdi dir="ltr" className="text-sm font-semibold tabular-nums">{s.serial ?? "مسودة"}</bdi>
                            {s.internalName && <span className="truncate text-sm font-medium">{s.internalName}</span>}
                            {s.renews && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">تجديد</span>}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {[s.location || "—", elevatorsCount(s.elevatorsCount), s.elevatorType].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        {s.linked ? <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">مضاف</span>
                          : missing ? <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">{missing}</span> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {available.length === 0 && <p className="text-sm text-muted-foreground">كل عقود العميل أُضيفت مبانيها. استخدم «يدوي» لمبنى آخر.</p>}
              {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
            </DialogBody>
            <div className="px-6 pt-4 pb-6">
              <Button type="button" size="lg" disabled={busy || !rootId || available.length === 0} onClick={() => void pullFromContract()} className="h-12 w-full rounded-full text-base font-bold">
                {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الإضافة…" : "إضافة من العقد"}
              </Button>
            </div>
          </div>
        ) : (
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={save}>
          <DialogBody className="flex flex-col gap-4 px-6 pb-2">
            {isBuilding && (
              <div><label htmlFor="as-label" className={lbl}>اسم المبنى <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
                <input id="as-label" autoFocus maxLength={200} className={fieldClassName} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="مثال: شقق فواز الذهبي 1" /></div>
            )}
            <div><label htmlFor="as-name" className={lbl}>{isBuilding ? "الموقع" : "اسم المصعد أو رقمه"}</label>
              <input id="as-name" required autoFocus={!isBuilding} maxLength={isBuilding ? 200 : 100} className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)}
                placeholder={isBuilding ? "مثال: العزيزية" : "مثال: مصعد 1، مصعد الخدمة"} />
              {isBuilding && <p className="mt-1.5 text-xs text-muted-foreground">كما في «الكائن في» بالعقد. مبانٍ متعددة في موقع واحد تُميَّز باسم المبنى.</p>}</div>
            {isBuilding ? (
              <div><label htmlFor="as-addr" className={lbl}>العنوان <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
                <input id="as-addr" maxLength={500} className={fieldClassName} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="الشارع، المدينة" /></div>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                <div><label htmlFor="as-type" className={lbl}>النوع <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
                  <input id="as-type" maxLength={100} className={fieldClassName} value={type} onChange={(e) => setType(e.target.value)} placeholder="ركاب، بضائع…" /></div>
                <div><label htmlFor="as-floors" className={lbl}>الأدوار <span className="text-xs font-normal text-muted-foreground">(اختياري)</span></label>
                  <input id="as-floors" type="number" min={1} max={300} inputMode="numeric" dir="ltr" className={cn(fieldClassName, "text-right tabular-nums")} value={floors} onChange={(e) => setFloors(e.target.value)} /></div>
              </div>
            )}
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="px-6 pt-4 pb-6">
            <Button type="submit" size="lg" disabled={busy || !name.trim()} className="h-12 w-full rounded-full text-base font-bold">
              {busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy ? "جارٍ الحفظ…" : existing ? "حفظ التعديلات" : "إضافة"}
            </Button>
          </div>
        </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
