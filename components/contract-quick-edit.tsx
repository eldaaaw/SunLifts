"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { IdentityConfirmDialog, confirmFetch } from "./identity-confirm-dialog";
import { Input } from "./ui/input";
import { Select } from "./ui/select";
import { neutralFieldClassName } from "./ui/field";
import { CONTRACT_STATES, STATE_LABEL, type ContractState } from "@/lib/tracking-labels";

/** زر القلم: خافت حتى المرور عليه، وهدف لمس 44px لا يغيّر ارتفاع السطر (هامش سالب) */
function PencilButton({ label, onClick, text }: { label: string; onClick: () => void; text?: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={text ? undefined : label}
      className={`-my-2.5 inline-flex min-h-11 items-center justify-center gap-1 rounded-full text-sm font-medium text-slate-400 transition-colors hover:text-slate-700 focus-visible:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${text ? "px-2" : "min-w-11"}`}>
      <Pencil aria-hidden="true" className="size-4" strokeWidth={1.75} />{text}
    </button>
  );
}

/** تعديل الاسم الداخلي بتأكيد كلمة المرور (بلا مراجعة جديدة). بلا اسم: «إضافة اسم داخلي» */
export function InternalNameQuickEdit({ rootId, name }: { rootId: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(name);
  return (
    <>
      <PencilButton label="تعديل الاسم الداخلي" text={name ? undefined : "إضافة اسم داخلي"} onClick={() => { setValue(name); setOpen(true); }} />
      <IdentityConfirmDialog open={open} onOpenChange={setOpen} action="contract.internal-name" title="الاسم الداخلي"
        canSave={value.trim() !== name.trim()}
        onSave={async (password) => { await confirmFetch(`/api/contracts/${rootId}`, "PATCH", { password, internalName: value }); router.refresh(); }}>
        <label htmlFor="quick-internal-name" className="mb-2 block text-sm font-semibold">الاسم الداخلي</label>
        <Input id="quick-internal-name" autoFocus autoComplete="off" maxLength={255} placeholder="مثل: برج الريان، المصعد الخلفي"
          value={value} onChange={(e) => setValue(e.target.value)} className={neutralFieldClassName} />
        <p className="mt-2 text-xs text-slate-500">داخلي، لا يُطبع في العقد. اتركه فارغاً لحذفه.</p>
      </IdentityConfirmDialog>
    </>
  );
}

/** تعديل حالة العقد بتأكيد كلمة المرور */
export function StateQuickEdit({ rootId, state }: { rootId: string; state: ContractState }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<ContractState>(state);
  return (
    <>
      <PencilButton label="تعديل حالة العقد" onClick={() => { setValue(state); setOpen(true); }} />
      <IdentityConfirmDialog open={open} onOpenChange={setOpen} action="contract.state" title="حالة العقد" canSave={value !== state}
        onSave={async (password) => { await confirmFetch(`/api/contracts/${rootId}`, "PATCH", { password, state: value }); router.refresh(); }}>
        <label htmlFor="quick-state" className="mb-2 block text-sm font-semibold">حالة العقد</label>
        <Select id="quick-state" autoFocus value={value} onChange={(e) => setValue(e.target.value as ContractState)} className="focus-visible:border-slate-900 focus-visible:ring-slate-900/15">
          {CONTRACT_STATES.map((s) => <option key={s} value={s}>{STATE_LABEL[s]}</option>)}
        </Select>
        {value === "cancelled" && state !== "cancelled" && (
          <p className="mt-2 text-xs text-slate-500">يبقى العقد في الأرشيف بحالة «ملغي» ولا يُحتسب في القيم والتنبيهات، ويمكن إعادة تفعيله لاحقاً.</p>
        )}
      </IdentityConfirmDialog>
    </>
  );
}
