"use client";
import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ellipsis, Eye, EyeOff, LockOpen, Pencil, Plus, Trash2, UserCheck, UserX } from "lucide-react";
import { cn } from "cn";
import { btn, ui } from "./archive-ui";
import { Button } from "./ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { dangerFieldClassName, fieldClassName } from "./ui/field";
import { Switch } from "./ui/switch";
import { ChoiceSelect } from "./ui/choice-select";
import { activityLabel, todayRiyadh } from "@/lib/dates";
import { DASHBOARD_PERMS, PERM_REQUIRES, PERMISSIONS, type Perm } from "@/lib/permissions";
import { PermissionMatrix } from "./permission-matrix";
import type { RoleRow, UserRow } from "@/lib/admin";
import { JOB_TITLE_MAX, PROFESSIONS } from "@/lib/specialty";

// حقول نافذتي المستخدم: خلفية رمادية خفيفة بدل البيضاء (حواف ناعمة وزوايا xl من fieldClassName)
const userField = cn(fieldClassName, "bg-muted/30");

// المهنة: إحدى القائمة، أو «أخرى» بمسمى يُكتب يدوياً. "" = لم تُختر بعد
const OTHER = "other";
type Job = { choice: string; custom: string };
const jobOf = (title: string): Job =>
  !title ? { choice: "", custom: "" } : (PROFESSIONS as readonly string[]).includes(title) ? { choice: title, custom: "" } : { choice: OTHER, custom: title };
/** ما يُحفظ: المسمى المكتوب عند «أخرى»، وإلا المهنة المختارة */
const jobTitleOf = (j: Job) => (j.choice === OTHER ? j.custom.trim() : j.choice);

/** قائمة المهنة، وحقل المسمى تحتها ينزلق للظهور عند «إضافة وظيفة أخرى…» */
function ProfessionField({ id, value, onChange }: { id: string; value: Job; onChange: (v: Job) => void }) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <label htmlFor={`${id}-job`} className={lbl}>المهنة</label>
        <ChoiceSelect id={`${id}-job`} className={userField} value={value.choice} placeholder="اختر المهنة"
          onValueChange={(choice) => onChange({ ...value, choice })}
          options={[...PROFESSIONS.map((p) => ({ value: p, label: p })), { value: OTHER, label: "إضافة وظيفة أخرى…" }]} />
      </div>
      {value.choice === OTHER && (
        <div className="animate-in fade-in slide-in-from-top-2 duration-200 motion-reduce:animate-none">
          <label htmlFor={`${id}-job-x`} className="sr-only">المسمى الوظيفي</label>
          <input id={`${id}-job-x`} className={userField} placeholder="اكتب المسمى الوظيفي..." maxLength={JOB_TITLE_MAX} required autoFocus
            value={value.custom} onChange={(e) => onChange({ ...value, custom: e.target.value })} />
        </div>
      )}
    </div>
  );
}

/** كلمة المرور بزر إظهار/إخفاء في طرف الحقل */
function PasswordInput({ id, value, onChange, required }: { id: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <input id={id} type={shown ? "text" : "password"} className={cn(userField, "pe-12 text-right")} dir="ltr" autoComplete="new-password"
        minLength={8} required={required} value={value} onChange={(e) => onChange(e.target.value)} />
      <button type="button" onClick={() => setShown((x) => !x)} aria-label={shown ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"} aria-pressed={shown}
        className="absolute end-1 top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary">
        {shown ? <EyeOff aria-hidden="true" className="size-[18px]" /> : <Eye aria-hidden="true" className="size-[18px]" />}
      </button>
    </div>
  );
}
const groupTitle = "mb-3 text-xs font-semibold text-muted-foreground";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}
const Err = ({ m }: { m: string | null }) => (m ? <p role="alert" className="mt-2 text-sm text-red-700">{m}</p> : null);
function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function run(fn: () => Promise<unknown>, after?: () => void, onFail?: () => void) {
    setBusy(true); setErr(null);
    try { await fn(); after?.(); router.refresh(); } catch (x) { setErr((x as Error).message); onFail?.(); } finally { setBusy(false); }
  }
  return { busy, err, run, setErr };
}

/* ---------------- المستخدمون: قائمة مجمّعة، والإضافة والتعديل والحذف في نوافذ ---------------- */
const dialogCls = "max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md";
const lbl = "mb-1.5 block text-sm font-medium";
// ألوان صورة الحروف: ثابتة لكل مستخدم (من معرّفه) فلا تتبدّل بين الزيارات
const AVATAR = ["bg-sky-100 text-sky-700", "bg-violet-100 text-violet-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-slate-200 text-slate-700"];
const avatarTone = (id: string) => AVATAR[[...id].reduce((t, c) => t + c.charCodeAt(0), 0) % AVATAR.length];
const initial = (name: string) => name.replace(/^(م\.|د\.|أ\.)\s*/, "").trim().charAt(0) || "؟";

/** زر «إضافة مستخدم» يفتح نموذج الإضافة في نافذة */
/** إضافة مستخدم. trigger: زر بديل (مثل «+» في صفحة فريق العمل) */
export function UserCreateDialog({ trigger }: { roles?: RoleRow[]; trigger?: ReactNode }) {
  const a = useAction();
  const [open, setOpen] = useState(false);
  // بلا دور: الخادم يعطي الموظف الجديد الدور الأقل صلاحيات، ويغيّره المدير من «تعديل المستخدم»
  const blank = { username: "", displayName: "", password: "", phone: "" };
  const [v, setV] = useState(blank);
  const [job, setJob] = useState<Job>(jobOf(""));
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!a.busy) { setOpen(o); if (o) { setV(blank); setJob(jobOf("")); a.setErr(null); } } }}>
      <DialogTrigger asChild>
        {trigger ?? <Button size="action"><Plus data-icon="inline-start" />إضافة مستخدم</Button>}
      </DialogTrigger>
      <DialogContent dir="rtl" className={dialogCls}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">إضافة مستخدم</DialogTitle>
          <DialogDescription>أدخل بيانات الموظف الجديد ليتم إضافته للنظام.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => { e.preventDefault(); a.run(() => call("/api/admin/users", "POST", { ...v, jobTitle: jobTitleOf(job) }), () => setOpen(false)); }}>
          <DialogBody className="flex flex-col gap-6 px-6 pb-2">
            <fieldset>
              <legend className={groupTitle}>البيانات الشخصية</legend>
              <div className="grid grid-cols-2 gap-4">
                <div><label htmlFor="nu-n" className={lbl}>الاسم الظاهر</label><input id="nu-n" className={userField} value={v.displayName} onChange={set("displayName")} required autoFocus /></div>
                <div><label htmlFor="nu-ph" className={lbl}>الجوال</label>
                  <input id="nu-ph" type="tel" inputMode="tel" dir="ltr" autoComplete="off" placeholder="05XXXXXXXX" className={cn(userField, "text-right")} value={v.phone} onChange={set("phone")} /></div>
              </div>
            </fieldset>
            <fieldset>
              <legend className={groupTitle}>بيانات الدخول</legend>
              <div className="grid grid-cols-2 gap-4">
                <div><label htmlFor="nu-u" className={lbl}>اسم المستخدم <span className="text-xs font-normal text-muted-foreground">(بالإنجليزية)</span></label>
                  <input id="nu-u" className={cn(userField, "text-right")} dir="ltr" autoComplete="off" value={v.username} onChange={set("username")} required /></div>
                <div><label htmlFor="nu-p" className={lbl}>كلمة المرور <span className="text-xs font-normal text-muted-foreground">(8+)</span></label>
                  <PasswordInput id="nu-p" value={v.password} onChange={(x) => setV({ ...v, password: x })} required /></div>
              </div>
            </fieldset>
            <fieldset>
              <legend className={groupTitle}>المهنة</legend>
              <ProfessionField id="nu" value={job} onChange={setJob} />
            </fieldset>
            <Err m={a.err} />
          </DialogBody>
          <div className="flex shrink-0 flex-col px-6 pt-4 pb-6">
            <Button type="submit" size="lg" disabled={a.busy || !jobTitleOf(job)} className="h-12 w-full rounded-full text-base font-bold">{a.busy ? "جارٍ الإضافة…" : "إضافة المستخدم"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** صف مستخدم: الهوية في البداية، ثم الدور وآخر دخول، والإجراءات في قائمة «المزيد» في النهاية */
/** meIsAdmin: من لا يملك دور المدير لا يدير حسابات المديرين ولا يمنح دورهم (يُفرض في الخادم أيضاً، lib/admin.ts) */
export function UserItem({ u, roles, meId, meIsAdmin }: { u: UserRow; roles: RoleRow[]; meId: string; meIsAdmin: boolean }) {
  const a = useAction();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const self = u.id === meId;
  const manageable = meIsAdmin || !u.isAdmin;
  const last = u.lastLoginAt ? activityLabel(u.lastLoginAt, todayRiyadh()) : null;
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 sm:flex-nowrap ${u.active ? "" : "bg-secondary/40"}`}>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-full text-base font-bold ${u.active ? avatarTone(u.id) : "bg-slate-200 text-slate-500"}`}>{initial(u.displayName)}</span>
        <div className="min-w-0">
          <p className={`flex flex-wrap items-center gap-x-2 text-lg font-bold leading-snug ${u.active ? "" : "text-muted-foreground"}`}>
            <span className="truncate">{u.displayName}</span>
            {self && <span className="text-xs font-normal text-muted-foreground">(أنت)</span>}
          </p>
          <p className="truncate text-sm text-muted-foreground"><bdi dir="ltr">{u.username}</bdi>{u.phone && <> · <bdi dir="ltr">{u.phone}</bdi></>}</p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 ps-14 sm:ps-0">
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${u.isAdmin ? "bg-primary/10 text-primary" : "bg-secondary text-foreground/80"}`}>{u.roleName}</span>
        {!u.active && <span className="rounded-full bg-red-50 px-3 py-1 text-xs font-semibold text-red-700">موقوف</span>}
        {u.mustChangePassword && <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">كلمة مرور مؤقتة</span>}
        <span className="text-sm text-muted-foreground" title={last?.title}>{last ? <>آخر دخول: {last.label}</> : "لم يدخل بعد"}</span>
      </div>
      {manageable && <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`خيارات ${u.displayName}`} disabled={a.busy}
            className="press-feedback flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-black/5 hover:text-foreground data-[state=open]:bg-black/5 disabled:opacity-50">
            <Ellipsis className="size-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setDialog("edit")}><Pencil />تعديل</DropdownMenuItem>
          {!self && (
            <>
              <DropdownMenuItem onSelect={() => a.run(() => call(`/api/admin/users/${u.id}`, "PATCH", { active: !u.active }))}>
                {u.active ? <><UserX />إيقاف</> : <><UserCheck />تنشيط</>}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => a.run(async () => { const r = await call(`/api/admin/users/${u.id}/unlock`, "POST", {}); toast.success(r?.cleared ? "فُك قفل الدخول" : "الحساب غير مقفل"); })}>
                <LockOpen />فك قفل الدخول
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}><Trash2 />حذف</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>}
      {a.err && <div className="basis-full"><Err m={a.err} /></div>}
      <UserEditDialog open={dialog === "edit"} onClose={() => setDialog(null)} u={u} roles={meIsAdmin ? roles : roles.filter((r) => !r.isAdmin)} />
      {!self && <UserDeleteDialog open={dialog === "delete"} onClose={() => setDialog(null)} u={u} />}
    </li>
  );
}

export function UserEditDialog({ open, onClose, u, roles }: { open: boolean; onClose: () => void; u: UserRow; roles: RoleRow[] }) {
  const a = useAction();
  const [name, setName] = useState(u.displayName); const [role, setRole] = useState(u.roleId); const [pw, setPw] = useState("");
  const [phone, setPhone] = useState(u.phone); const [job, setJob] = useState<Job>(jobOf(u.jobTitle));
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!a.busy) { if (o) { setName(u.displayName); setRole(u.roleId); setPw(""); setPhone(u.phone); setJob(jobOf(u.jobTitle)); a.setErr(null); } else onClose(); } }}>
      <DialogContent dir="rtl" className={dialogCls}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">تعديل المستخدم</DialogTitle>
          <DialogDescription><bdi dir="ltr">{u.username}</bdi> · تغيير الدور أو كلمة المرور يُخرجه من جلساته الحالية.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); a.run(() => call(`/api/admin/users/${u.id}`, "PATCH", { displayName: name, phone, ...(job.choice ? { jobTitle: jobTitleOf(job) } : {}), ...(role !== u.roleId ? { roleId: role } : {}), ...(pw ? { password: pw } : {}) }), onClose); }}>
          <DialogBody className="flex flex-col gap-5 px-6 pb-2">
            <div className="grid grid-cols-2 gap-4">
              <div><label className={lbl} htmlFor={`en-${u.id}`}>الاسم الظاهر</label><input id={`en-${u.id}`} className={userField} value={name} onChange={(e) => setName(e.target.value)} required /></div>
              <div><label className={lbl} htmlFor={`eph-${u.id}`}>الجوال</label>
                <input id={`eph-${u.id}`} type="tel" inputMode="tel" dir="ltr" autoComplete="off" placeholder="05XXXXXXXX" className={cn(userField, "text-right")} value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
            </div>
            <ProfessionField id={`e-${u.id}`} value={job} onChange={setJob} />
            {/* الدور (الصلاحيات) يُعدَّل هنا فقط؛ الموظف الجديد يبدأ بالدور الأقل صلاحيات */}
            <div><label htmlFor={`er-${u.id}`} className={lbl}>الدور <span className="text-xs font-normal text-muted-foreground">(الصلاحيات)</span></label>
              <ChoiceSelect id={`er-${u.id}`} className={userField} value={role} onValueChange={setRole} options={roles.map((r) => ({ value: r.id, label: r.name }))} /></div>
            <div><label className={lbl} htmlFor={`ep-${u.id}`}>كلمة مرور جديدة <span className="text-xs font-normal text-muted-foreground">(اتركها فارغة للإبقاء)</span></label>
              <PasswordInput id={`ep-${u.id}`} value={pw} onChange={setPw} /></div>
            <Err m={a.err} />
          </DialogBody>
          <div className="flex shrink-0 flex-col px-6 pt-4 pb-6">
            <Button type="submit" size="lg" disabled={a.busy} className="h-12 w-full rounded-full text-base font-bold">{a.busy ? "جارٍ الحفظ…" : "حفظ التعديلات"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** حذف نهائي: نافذة تنبيه تطلب كلمة مرور من يحذف (يُتحقق منها في الخادم)، والزر معطّل حتى تُكتب */
function UserDeleteDialog({ open, onClose, u }: { open: boolean; onClose: () => void; u: UserRow }) {
  const a = useAction();
  const [pw, setPw] = useState("");
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o && !a.busy) { setPw(""); a.setErr(null); onClose(); } }}>
      <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600"><Trash2 className="size-5" /></span>
          <AlertDialogTitle className="text-lg font-bold">حذف «{u.displayName}»؟</AlertDialogTitle>
        </div>
        <AlertDialogDescription className="text-sm leading-6 text-muted-foreground">
          يُحذف الحساب نهائياً ولا يستطيع الدخول بعدها، ولا يمكن التراجع. لإيقافه مؤقتاً استخدم «إيقاف» بدلاً من الحذف.
        </AlertDialogDescription>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (pw) a.run(() => call(`/api/admin/users/${u.id}`, "DELETE", { password: pw }), () => { setPw(""); onClose(); }, () => setPw("")); }}>
          <div>
            <label className={lbl} htmlFor={`dp-${u.id}`}>أدخل كلمة مرورك لتأكيد الحذف</label>
            <input id={`dp-${u.id}`} type="password" autoComplete="current-password" required dir="ltr" disabled={a.busy} autoFocus
              aria-invalid={a.err ? true : undefined} className={`${dangerFieldClassName} text-right`} value={pw} onChange={(e) => setPw(e.target.value)} />
          </div>
          <Err m={a.err} />
          <div className="flex flex-col gap-2 pt-1">
            <Button type="submit" disabled={!pw || a.busy} className="h-11 w-full rounded-xl bg-destructive text-base font-bold text-white hover:bg-destructive/90 disabled:bg-destructive/40">{a.busy ? "جارٍ الحذف…" : "حذف نهائياً"}</Button>
            <AlertDialogCancel asChild><Button type="button" variant="secondary" disabled={a.busy} className="h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
          </div>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ---------------- الأدوار: قائمة رئيسية (حبّات) وتفاصيل الدور المختار في المكان نفسه ---------------- */
// «ملخص الأعمال» قسم خاص أعلى التفاصيل (يُحفظ فور التبديل)، وباقي الصلاحيات في مصفوفة الأقسام × الإجراءات
// المفاتيح التي تعتمد على مفتاح ما (إيقافه يوقفها): عكس PERM_REQUIRES
const dependentsOf = (k: string) => (Object.entries(PERM_REQUIRES) as [Perm, Perm[]][]).filter(([, req]) => req.includes(k as Perm)).map(([d]) => d as string);

export function RolesManager({ roles }: { roles: RoleRow[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<string>(roles.find((r) => !r.isAdmin)?.id ?? roles[0]?.id ?? "new");
  const role = roles.find((r) => r.id === selected);
  const isNew = !role;
  const [name, setName] = useState(role?.name ?? "");
  const [perms, setPerms] = useState<string[]>(role?.permissions ?? []);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [working, setWorking] = useState(false); const [err, setErr] = useState<string | null>(null);
  // يبقى النموذج مشغولاً حتى تصل بيانات الأدوار المحدّثة (فلا يُنشأ الدور مرتين، ويظهر الدور الجديد مختاراً)
  const [refreshing, startRefresh] = useTransition();
  const busy = working || refreshing;
  const locked = role?.isAdmin ?? false;
  const dirty = !locked && (name.trim() !== (role?.name ?? "") || [...perms].sort().join() !== [...(role?.permissions ?? [])].sort().join());

  // اختيار دور آخر يعرض تفاصيله في المكان نفسه؛ التعديلات غير المحفوظة تُسأل عنها أولاً
  function pick(id: string) {
    if (id === selected) return;
    if (dirty && !window.confirm("لديك تعديلات لم تُحفظ على هذا الدور. تجاهلها؟")) return;
    const r = roles.find((x) => x.id === id);
    setSelected(id); setName(r?.name ?? ""); setPerms(r?.permissions ?? []); setErr(null);
  }
  // التبعيات: تشغيل «إضافة بنود للمكتبة» يشغّل «الوصول للمكتبة»، وإيقاف الوصول يوقف الإضافة والإدارة
  const toggle = (k: string, on: boolean) => setPerms((p) => (on
    ? [...new Set([...p, k, ...(PERM_REQUIRES[k as Perm] ?? [])])]
    : p.filter((x) => x !== k && !dependentsOf(k).includes(x))));
  const withKey = (list: string[], k: string, on: boolean) => (on ? [...new Set([...list, k])] : list.filter((x) => x !== k));

  // صلاحيات ملخص الأعمال تُحفظ فور التبديل (كإعدادات iOS): تُبنى على المحفوظ لا على مسودة النموذج،
  // فلا يُحفظ معها اسم أو صلاحيات أخرى لم تُحفظ بعد. والمفاتيح معطّلة أثناء الحفظ فلا يتسابق تبديلان
  async function toggleNow(k: string, on: boolean) {
    if (!role || locked) return;
    setPerms((p) => withKey(p, k, on));
    setWorking(true);
    try {
      await call(`/api/admin/roles/${role.id}`, "PUT", { name: role.name, permissions: withKey(role.permissions, k, on) });
      toast.success("تم تحديث الصلاحية بنجاح", { duration: 1600 });
      startRefresh(() => router.refresh());
    } catch (x) {
      setPerms((p) => withKey(p, k, !on));
      toast.error((x as Error).message);
    } finally { setWorking(false); }
  }

  async function run(fn: () => Promise<{ id?: string }>, after?: (j: { id?: string }) => void) {
    setWorking(true); setErr(null);
    try { const j = await fn(); after?.(j); startRefresh(() => router.refresh()); } catch (x) { setErr((x as Error).message); } finally { setWorking(false); }
  }
  const save = () => run(
    () => (isNew ? call("/api/admin/roles", "POST", { name, permissions: perms }) : call(`/api/admin/roles/${role.id}`, "PUT", { name, permissions: perms })),
    (j) => { if (isNew && j.id) setSelected(j.id); },
  );
  const granted = locked ? PERMISSIONS.length : perms.length;
  const pill = (on: boolean) => `inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${on ? "bg-primary text-primary-foreground shadow-sm" : "bg-white text-foreground ring-1 ring-black/5 hover:bg-secondary"}`;

  return (
    <div className="space-y-5">
      {/* القائمة الرئيسية: الأدوار حبّات، و«دور جديد» في آخرها */}
      <div role="tablist" aria-label="الأدوار" className="flex gap-2 overflow-x-auto pb-1">
        {roles.map((r) => (
          <button key={r.id} type="button" role="tab" aria-selected={r.id === selected} onClick={() => pick(r.id)} className={pill(r.id === selected)}>
            {r.name}<span className={`text-xs tabular-nums ${r.id === selected ? "text-primary-foreground/80" : "text-muted-foreground"}`}>{r.users}</span>
          </button>
        ))}
        <button type="button" role="tab" aria-selected={isNew} onClick={() => pick("new")}
          className={`${pill(isNew)} ${isNew ? "" : "bg-transparent text-primary ring-1 ring-dashed ring-primary/30 hover:bg-primary/5"}`}>
          <Plus aria-hidden="true" className="size-4" />دور جديد
        </button>
      </div>

      {/* التفاصيل: الاسم ثم بطاقات المجموعات بمفاتيح التشغيل */}
      <form role="tabpanel" aria-label={isNew ? "دور جديد" : `صلاحيات ${role.name}`} className="space-y-5" onSubmit={(e) => { e.preventDefault(); if (!locked) void save(); }}>
        <div className="flex flex-wrap items-end justify-between gap-4 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5">
          <div className="min-w-56 flex-1">
            <label htmlFor="role-name" className={lbl}>{isNew ? "اسم الدور الجديد" : "اسم الدور"}</label>
            <input id="role-name" className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} disabled={locked} required maxLength={50} placeholder="مثال: فني صيانة" />
          </div>
          <p className="text-sm text-muted-foreground">
            {isNew ? "لم يُسنَد بعد" : `${role.users === 0 ? "لا مستخدمين" : role.users === 1 ? "مستخدم واحد" : role.users === 2 ? "مستخدمان" : `${role.users} مستخدمين`}`} · <span className="font-semibold text-foreground tabular-nums">{granted}</span> من {PERMISSIONS.length} صلاحية
          </p>
        </div>
        {locked && <p className="rounded-2xl bg-primary/5 px-4 py-3 text-sm text-foreground">دور المدير يملك كل الصلاحيات دائماً ولا يمكن تعديله أو حذفه.</p>}

        {/* صلاحيات ملخص الأعمال بأسلوب إعدادات iOS: قائمة مجمّعة، العنوان والوصف في البداية والمفتاح في النهاية (يسار) */}
        <section aria-labelledby="dash-perms-title">
          <h3 id="dash-perms-title" className="mb-3 px-2 text-sm font-bold text-muted-foreground">صلاحيات ملخص الأعمال</h3>
          <ul className="overflow-hidden rounded-2xl bg-secondary/30">
            {DASHBOARD_PERMS.map((p) => (
              <li key={p.key} className="flex items-center justify-between gap-4 border-b border-border/40 p-4 transition-colors last:border-0 hover:bg-secondary/50">
                <label htmlFor={`perm-${p.key}`} className="flex min-w-0 cursor-pointer flex-col gap-1">
                  <span className="text-sm font-medium">{p.title}</span>
                  <span id={`perm-${p.key}-hint`} className="text-xs text-muted-foreground">{p.hint}</span>
                </label>
                <Switch id={`perm-${p.key}`} aria-describedby={`perm-${p.key}-hint`} className="data-[state=checked]:bg-primary"
                  checked={locked || perms.includes(p.key)} disabled={locked || busy}
                  // دور جديد لم يُنشأ بعد: يُحفظ مع «إنشاء الدور»
                  onCheckedChange={(v) => (isNew ? toggle(p.key, v) : void toggleNow(p.key, v))} />
              </li>
            ))}
          </ul>
          {!isNew && !locked && <p className="mt-2 px-2 text-xs text-muted-foreground">تُحفظ هذه الصلاحيات فور تبديلها.</p>}
        </section>

        <PermissionMatrix perms={perms} locked={locked} disabled={busy} onToggle={toggle}
          onSet={(keys, on) => keys.forEach((k) => toggle(k, on))} />

        {/* الإجراءات مثبّتة أسفل منطقة التفاصيل، في بداية السطر (يمين): الحفظ ثم الحذف */}
        {!locked && (
          <div className="sticky bottom-[var(--app-nav-clearance,0px)] z-10 -mx-1 flex flex-wrap items-center gap-3 rounded-2xl glass-surface p-3 shadow-sm ring-1 ring-black/5">
            <Button type="submit" disabled={busy || (!isNew && !dirty) || !name.trim()} className="h-11 rounded-xl px-6 font-bold">
              {busy ? "جارٍ الحفظ…" : isNew ? "إنشاء الدور" : "حفظ التعديلات"}
            </Button>
            {!isNew && (
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirmDelete(true)} className="h-11 rounded-xl px-5 font-semibold text-destructive hover:bg-red-50 hover:text-destructive">
                <Trash2 data-icon="inline-start" />حذف الدور
              </Button>
            )}
            {dirty && <span className="text-sm text-muted-foreground">تعديلات لم تُحفظ</span>}
            {err && <p role="alert" className="basis-full text-sm text-red-700">{err}</p>}
          </div>
        )}
      </form>

      {role && !locked && (
        <AlertDialog open={confirmDelete} onOpenChange={(o) => { if (!busy) setConfirmDelete(o); }}>
          <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
            <AlertDialogTitle className="text-lg font-bold">حذف الدور «{role.name}»؟</AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-6 text-muted-foreground">
              {role.users > 0 ? `يحمل هذا الدور ${role.users} ${role.users === 1 ? "مستخدم" : "مستخدمين"}؛ انقلهم إلى دور آخر قبل حذفه.` : "يُحذف الدور نهائياً ولا يمكن التراجع."}
            </AlertDialogDescription>
            <div className="flex flex-col gap-2">
              <Button type="button" disabled={busy || role.users > 0} className="h-11 w-full rounded-xl bg-destructive text-base font-bold text-white hover:bg-destructive/90 disabled:bg-destructive/40"
                onClick={() => run(() => call(`/api/admin/roles/${role.id}`, "DELETE"), () => { setConfirmDelete(false); const next = roles.find((r) => r.id !== role.id && !r.isAdmin) ?? roles.find((r) => r.id !== role.id); setSelected(next?.id ?? "new"); setName(next?.name ?? ""); setPerms(next?.permissions ?? []); })}>
                {busy ? "جارٍ الحذف…" : "حذف الدور"}
              </Button>
              <AlertDialogCancel asChild><Button type="button" variant="secondary" disabled={busy} className="h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}

/* ---------------- كلمة مرور حسابي ---------------- */
/** afterChange: صفحة يُنتقل إليها بعد النجاح (صفحة «كلمة مرور مؤقتة» تعود للنظام) */
export function PasswordForm({ afterChange }: { afterChange?: string } = {}) {
  const a = useAction();
  const router = useRouter();
  const [cur, setCur] = useState(""); const [nw, setNw] = useState(""); const [ok, setOk] = useState(false);
  return (
    <form className={`${ui.card} grid max-w-md gap-3 p-4`} onSubmit={(e) => { e.preventDefault(); setOk(false); a.run(() => call("/api/auth/password", "POST", { current: cur, next: nw }), () => { setCur(""); setNw(""); setOk(true); if (afterChange) { router.replace(afterChange); router.refresh(); } }); }}>
      <div><label htmlFor="pw-c" className={ui.label}>كلمة المرور الحالية</label><input id="pw-c" type="password" autoComplete="current-password" className={ui.field} dir="ltr" value={cur} onChange={(e) => setCur(e.target.value)} required /></div>
      <div><label htmlFor="pw-n" className={ui.label}>كلمة المرور الجديدة (8 أحرف فأكثر)</label><input id="pw-n" type="password" autoComplete="new-password" minLength={8} className={ui.field} dir="ltr" value={nw} onChange={(e) => setNw(e.target.value)} required /></div>
      <div className="flex items-center gap-3"><button className={btn.primary} disabled={a.busy}>تغيير كلمة المرور</button>{ok && <span role="status" className="text-sm text-accent-foreground">تم التغيير</span>}</div>
      <Err m={a.err} />
    </form>
  );
}
