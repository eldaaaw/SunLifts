"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { HandCoins } from "lucide-react";
import { Select } from "./ui/select";
import { send } from "./payroll-dialogs";

/**
 * العميل «تابع لـ» شخص في الحسابات الجارية (مالك أو وسيط يستلم المبالغ عنه):
 * يُقترح أولاً عند تحويل مطالبات العميل. التغيير لمن يعدّل الحسابات، والعرض لمن يراها.
 */
export function ClientParty({ clientId, partyId, parties, canEdit }: { clientId: string; partyId: string | null; parties: { id: string; name: string }[]; canEdit: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const current = parties.find((p) => p.id === partyId);
  async function change(v: string) {
    setBusy(true);
    try { await send(`/api/clients/${clientId}/party`, "PUT", { partyId: v || null }); toast.success(v ? "رُبط العميل بالشخص" : "فُكّ الربط"); router.refresh(); }
    catch (x) { toast.error((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <section aria-label="تابع لـ" className="flex flex-wrap items-center gap-3 rounded-3xl border border-slate-200 bg-white px-4 py-3 shadow-sm sm:px-5">
      <HandCoins aria-hidden="true" className="size-5 text-slate-400" />
      <label htmlFor="cl-party" className="text-sm font-semibold">تابع لـ</label>
      {canEdit ? (
        <div className="min-w-52 flex-1 sm:max-w-xs">
          <Select id="cl-party" value={partyId ?? ""} disabled={busy} onChange={(e) => void change(e.target.value)}>
            <option value="">— لا أحد —</option>
            {parties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </div>
      ) : <span className="text-sm">{current?.name ?? "—"}</span>}
      {current && <Link href={`/finance/accounts/${current.id}`} className="text-sm font-medium text-primary hover:underline">حسابه الجاري</Link>}
      <p className="w-full text-xs text-muted-foreground">إن كان مالك أو وسيط يستلم المبالغ من هذا العميل، تُحوَّل مطالباته إليه بضغطة من صفحة العقد.</p>
    </section>
  );
}
