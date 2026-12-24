"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CircleAlert } from "lucide-react";
import { fieldClassName } from "./ui/field";

/**
 * مصعد أُنشئ تلقائياً بديلاً (needs_details، ترحيل 059): طلب قصير لإكمال بياناته من الزيارة أو صفحة العقد.
 * اختياري ولا يمنع شيئاً (إن تعذّرت قراءة اللوحة في الموقع تُنهى الزيارة كالمعتاد). الحفظ يزيل وسم «بيانات ناقصة».
 */
export function ElevatorDetailsPrompt({ elevator, onSaved }: {
  elevator: { id: string; serial: string; type: string; floors: number | null; plateSerial: string };
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [plate, setPlate] = useState(elevator.plateSerial);
  const [type, setType] = useState(elevator.type);
  const [floors, setFloors] = useState(elevator.floors ? String(elevator.floors) : "");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const id = `edp-${elevator.id}`;

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/elevators/${elevator.id}/details`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plateSerial: plate, type, floors: floors.trim() ? Number(floors) : "" }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? "تعذّر الحفظ");
      toast.success(`حُفظت بيانات المصعد ${elevator.serial}`);
      setOpen(false); onSaved?.(); router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }

  if (!open) return (
    <button type="button" onClick={() => setOpen(true)}
      className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100">
      <CircleAlert aria-hidden="true" className="size-3.5" />بيانات المصعد ناقصة: أكملها (اختياري)
    </button>
  );
  return (
    <form onSubmit={save} className="mt-2 grid gap-2 rounded-2xl bg-amber-50/70 p-3 ring-1 ring-amber-200 sm:grid-cols-3" aria-label={`بيانات المصعد ${elevator.serial}`}>
      <div>
        <label htmlFor={`${id}-p`} className="mb-1 block text-xs font-medium">رقم لوحة الصانع</label>
        <input id={`${id}-p`} maxLength={100} dir="ltr" className={fieldClassName} value={plate} onChange={(e) => setPlate(e.target.value)} placeholder="مثال: KONE 4512-88" />
      </div>
      <div>
        <label htmlFor={`${id}-t`} className="mb-1 block text-xs font-medium">النوع</label>
        <input id={`${id}-t`} maxLength={100} className={fieldClassName} value={type} onChange={(e) => setType(e.target.value)} placeholder="ركاب" />
      </div>
      <div>
        <label htmlFor={`${id}-f`} className="mb-1 block text-xs font-medium">عدد الأدوار</label>
        <input id={`${id}-f`} type="number" inputMode="numeric" min={1} max={300} dir="ltr" className={`${fieldClassName} text-right tabular-nums`} value={floors} onChange={(e) => setFloors(e.target.value)} />
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 sm:col-span-3">
        {err && <p role="alert" className="me-auto text-xs text-red-700">{err}</p>}
        <button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-black/5">لاحقاً</button>
        <button type="submit" disabled={busy} className="rounded-full bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60">{busy ? "جارٍ الحفظ…" : "حفظ البيانات"}</button>
      </div>
    </form>
  );
}
