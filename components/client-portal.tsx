"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Loader2, MessageCircle, UserPlus } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fieldClassName } from "@/components/ui/field";
import { phoneDisplay } from "@/lib/phone";
import { INVITE_DAYS, PORTAL_STATUS, type PortalUserRow } from "@/lib/portal-types";
import { pmFetch } from "./pm-client";

type Option = { id: string; name: string };
type Link = { url: string; wa: string };
const lbl = "mb-1.5 block text-sm font-medium";
const textBtn = "press-feedback inline-flex min-h-9 items-center rounded-full px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50";

/** بوابة العملاء في ملف العميل: دعوة ملاك المباني وتحديد مبانيهم وإلغاء وصولهم */
export function ClientPortal({ clientId, users, buildings, canFinance }: { clientId: string; users: PortalUserRow[]; buildings: Option[]; canFinance: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<PortalUserRow | "new" | null>(null), [link, setLink] = useState<(Link & { name: string }) | null>(null), [busy, setBusy] = useState<string | null>(null);
  async function act(id: string, fn: () => Promise<void>) {
    setBusy(id);
    try { await fn(); router.refresh(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  return (
    <section aria-labelledby="portal-h" className="space-y-2">
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 id="portal-h" className="text-sm font-medium text-muted-foreground">بوابة العملاء ({users.length})</h2>
        <button type="button" disabled={!buildings.length} onClick={() => setEditing("new")} className={cn(textBtn, "gap-1 text-primary hover:bg-primary/5")}><UserPlus className="size-4" />دعوة مستخدم</button>
      </div>
      {!users.length ? <p className="rounded-3xl bg-white px-5 py-6 text-center text-sm leading-6 text-muted-foreground shadow-sm ring-1 ring-black/5">{buildings.length ? "لا مستخدمين. ادعُ مالك المبنى أو مديره ليتابع الصيانة ويبلّغ عن الأعطال." : "أضف مبنى للعميل أولاً ثم ادعُ مستخدمي البوابة."}</p> : (
        <ul className="divide-y divide-black/5 rounded-3xl bg-white shadow-sm ring-1 ring-black/5">{users.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3">
            <div className="min-w-0 flex-1 basis-56">
              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">{u.name}<span className={cn("rounded-full px-2 py-0.5 text-xs", PORTAL_STATUS[u.status][1])}>{PORTAL_STATUS[u.status][0]}</span></p>
              <p className="text-xs leading-5 text-muted-foreground"><bdi dir="ltr">{phoneDisplay(u.phone)}</bdi> · {u.buildingIds.length ? `المباني: ${u.buildingIds.length} من ${buildings.length}` : <b className="text-amber-800">بلا مبانٍ: لا يرى شيئاً</b>}{u.canViewFinance && " · يرى المستحقات"}</p>
            </div>
            <div className="flex flex-wrap">
              {u.status !== "revoked" && <button type="button" disabled={!!busy} className={textBtn} onClick={() => setEditing(u)}>تعديل</button>}
              <button type="button" disabled={!!busy} className={textBtn} onClick={() => void act(u.id, async () => { setLink({ ...(await pmFetch<Link>(`/api/portal-users/${u.id}/invite`, "POST")), name: u.name }); })}>{busy === u.id ? "جارٍ…" : u.status === "revoked" ? "دعوة من جديد" : "رابط دعوة جديد"}</button>
              {u.status !== "revoked" && <button type="button" disabled={!!busy} className={cn(textBtn, "text-red-700 hover:bg-red-50")} onClick={() => { if (window.confirm(`إلغاء وصول «${u.name}» إلى البوابة؟ يخرج من كل أجهزته فوراً.`)) void act(u.id, async () => { await pmFetch(`/api/portal-users/${u.id}`, "DELETE"); toast.success("أُلغي الوصول"); }); }}>إلغاء الوصول</button>}
            </div>
          </li>))}</ul>
      )}
      {editing && <UserDialog clientId={clientId} user={editing === "new" ? null : editing} buildings={buildings} canFinance={canFinance} onClose={() => setEditing(null)} onLink={(l) => setLink(l)} />}
      {link && (
        <Dialog open onOpenChange={(o) => { if (!o) setLink(null); }}>
          <DialogContent dir="rtl" className="gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md">
            <DialogHeader className="px-6 pt-6 pb-4"><DialogTitle className="text-xl font-bold">رابط دعوة {link.name}</DialogTitle>
              <DialogDescription>أرسله بنفسك: لا يُرسل تلقائياً ولن يظهر مرة أخرى. يصلح مرة واحدة خلال {INVITE_DAYS} أيام.</DialogDescription></DialogHeader>
            <DialogBody className="px-6"><input readOnly dir="ltr" aria-label="رابط الدعوة" value={link.url} onFocus={(e) => e.target.select()} className={fieldClassName} /></DialogBody>
            <div className="flex gap-2 px-6 pt-4 pb-6">
              <Button type="button" size="lg" variant="outline" className="h-12 flex-1 rounded-full" onClick={() => navigator.clipboard.writeText(link.url).then(() => toast.success("نُسخ الرابط"), () => toast.error("تعذّر النسخ، انسخ الرابط يدوياً"))}><Copy data-icon="inline-start" />نسخ</Button>
              <a href={link.wa} target="_blank" rel="noreferrer" className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary font-semibold text-primary-foreground hover:bg-[var(--primary-hover)]"><MessageCircle aria-hidden="true" className="size-4" />واتساب</a>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}

function UserDialog({ clientId, user, buildings, canFinance, onClose, onLink }: { clientId: string; user: PortalUserRow | null; buildings: Option[]; canFinance: boolean; onClose: () => void; onLink: (l: Link & { name: string }) => void }) {
  const router = useRouter();
  const [name, setName] = useState(user?.name ?? ""), [phone, setPhone] = useState(user?.phone ?? ""), [finance, setFinance] = useState(user?.canViewFinance ?? false);
  const [ids, setIds] = useState<string[]>(user?.buildingIds ?? (buildings.length === 1 ? [buildings[0].id] : []));
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    const body = { name, buildingIds: ids, canViewFinance: finance };
    try {
      if (user) { await pmFetch(`/api/portal-users/${user.id}`, "PATCH", body); toast.success("حُفظت التعديلات"); }
      else onLink({ ...(await pmFetch<Link>(`/api/clients/${clientId}/portal`, "POST", { ...body, phone })), name });
      onClose(); router.refresh();
    } catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={busy}>
        <DialogHeader className="px-6 pt-6 pb-4"><DialogTitle className="text-xl font-bold">{user ? "تعديل مستخدم البوابة" : "دعوة إلى البوابة"}</DialogTitle>
          <DialogDescription>يرى المباني التي تختارها فقط: صيانتها وأعطالها.</DialogDescription></DialogHeader>
        <form onSubmit={save} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-4 px-6 pb-2">
            <div><label htmlFor="pu-n" className={lbl}>الاسم</label><input id="pu-n" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={fieldClassName} /></div>
            <div><label htmlFor="pu-p" className={lbl}>رقم الجوال</label><input id="pu-p" required type="tel" dir="ltr" readOnly={!!user} placeholder="05XXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} className={cn(fieldClassName, user && "text-muted-foreground")} /></div>
            <fieldset><legend className={lbl}>المباني</legend><ul className="max-h-56 divide-y divide-black/5 overflow-y-auto rounded-2xl border border-border">{buildings.map((b) => (
              <li key={b.id}><label className="flex min-h-11 cursor-pointer items-center gap-3 px-4 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={ids.includes(b.id)} onChange={(e) => setIds(e.target.checked ? [...ids, b.id] : ids.filter((x) => x !== b.id))} />{b.name}</label></li>))}</ul></fieldset>
            <label className={cn("flex items-start gap-3 text-sm", !canFinance && "opacity-60")}><input type="checkbox" className="mt-1 size-4 accent-primary" disabled={!canFinance} checked={finance} onChange={(e) => setFinance(e.target.checked)} />
              <span><b className="font-medium">يرى المستحقات المالية</b><span className="block text-xs leading-5 text-muted-foreground">{canFinance ? "العقود وعروض الأسعار التي كل مبانيها ضمن اختيارك." : "يتطلب صلاحية المطالبات المالية."}</span></span></label>
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="px-6 pt-4 pb-6"><Button type="submit" size="lg" disabled={busy || !name.trim() || (!user && (!phone.trim() || !ids.length))} className="h-12 w-full rounded-full text-base font-bold">{busy && <Loader2 data-icon="inline-start" className="animate-spin" />}{user ? "حفظ" : "إنشاء رابط الدعوة"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
