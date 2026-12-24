"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Briefcase, CalendarCheck, Crown, ListChecks, Loader2, MessageCircle, Pencil, Phone, Plus, Search, Trash2, UsersRound, X } from "lucide-react";
import { EmployeeProfileCard, profileActionClass } from "@/components/employee-profile-card";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle, AlertDialogTrigger, Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fieldClassName } from "@/components/ui/field";
import { UserCreateDialog, UserEditDialog } from "@/components/admin-ui";
import { nameInitial, normalizeAr } from "@/lib/arabic-search";
import { telNumber, waNumber } from "@/lib/phone";
import { SPECIALTIES, SPECIALTY_LABEL, SPECIALTY_PLURAL, type Specialty } from "@/lib/specialty";
import type { RoleRow, UserRow } from "@/lib/admin";
import type { TeamMember } from "@/lib/team";
import type { WorkTeam } from "@/lib/work-teams";

/* فريق العمل بأسلوب جهات الاتصال في iOS، بتبويبين: «الموظفين» (دليل ببحث وشرائح التخصص) و«الفرق» (لكل فريق مشرف
   وأعضاء بأدوارهم). الأرقام والتخصصات من صفحة الإدارة، والفرق يديرها من يدير المستخدمين من هذا التبويب نفسه. */

// لون صورة الحروف ثابت لكل موظف (من معرّفه) فلا يتبدّل بين الزيارات
const AVATAR = ["bg-sky-100 text-sky-700", "bg-violet-100 text-violet-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-slate-200 text-slate-700"];
const toneIndex = (id: string) => [...id].reduce((t, c) => t + c.charCodeAt(0), 0) % AVATAR.length;
const avatarTone = (id: string) => AVATAR[toneIndex(id)];
// الألوان نفسها تدرّجاً لصورة بطاقة الملف الكبيرة
const PORTRAIT = ["from-sky-100 to-sky-200 text-sky-700", "from-violet-100 to-violet-200 text-violet-700", "from-emerald-100 to-emerald-200 text-emerald-700", "from-amber-100 to-amber-200 text-amber-800", "from-rose-100 to-rose-200 text-rose-700", "from-slate-100 to-slate-200 text-slate-700"];

const employees = (n: number) => (n === 1 ? "موظف واحد" : n === 2 ? "موظفان" : n >= 3 && n <= 10 ? `${n} موظفين` : `${n} موظفاً`);
const teamsCount = (n: number) => (n === 0 ? "لا فرق بعد" : n === 1 ? "فريق واحد" : n === 2 ? "فريقان" : n <= 10 ? `${n} فرق` : `${n} فريقاً`);
const membersCount = (n: number) => (n === 1 ? "عضو واحد" : n === 2 ? "عضوان" : n >= 3 && n <= 10 ? `${n} أعضاء` : `${n} عضواً`);
type Filter = "all" | Specialty;
type Tab = "people" | "teams";

export async function api(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? "تعذّر الاتصال بالخادم. أعد المحاولة.");
  return j;
}

export function TeamDirectory({ members, teams, meId, canAdd, roles, users = [] }: { members: TeamMember[]; teams: WorkTeam[]; meId: string; canAdd: boolean; roles: RoleRow[]; users?: UserRow[] }) {
  const [tab, setTab] = useState<Tab>("people");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  // محرر الفريق: null مغلق، "new" فريق جديد، أو الفريق المراد تعديله
  const [editing, setEditing] = useState<WorkTeam | "new" | null>(null);
  // بطاقة ملف الموظف (تُفتح بالضغط على بطاقته)
  const [profile, setProfile] = useState<TeamMember | null>(null);
  // «تعديل» من بطاقة الملف: يُغلق الملف ويفتح نافذة تعديل المستخدم (للمدير)
  const [editUser, setEditUser] = useState<UserRow | null>(null);
  const editable = (m: TeamMember) => (canAdd ? users.find((u) => u.id === m.id) : undefined);
  const query = normalizeAr(q);
  const shown = useMemo(() => members.filter((m) =>
    (filter === "all" || m.specialty === filter) &&
    (!query || query.split(" ").every((w) => normalizeAr(`${m.name} ${m.jobTitle} ${m.role} ${m.specialty ? SPECIALTY_LABEL[m.specialty] : ""} ${m.phone}`).includes(w) || telNumber(m.phone).includes(w)))
  ), [members, filter, query]);
  const chips: { key: Filter; label: string; n: number }[] = [
    { key: "all", label: "الكل", n: members.length },
    ...SPECIALTIES.map((t) => ({ key: t, label: SPECIALTY_PLURAL[t], n: members.filter((m) => m.specialty === t).length })),
  ];
  const plus = "size-11 shrink-0 px-0";

  return (
    <div>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="type-large-title">فريق العمل</h1>
          <p className="mt-1 text-sm text-muted-foreground">{tab === "people" ? employees(members.length) : teamsCount(teams.length)}</p>
        </div>
        {/* «+» يتبع التبويب: موظف جديد أو فريق جديد */}
        {canAdd && (tab === "people"
          ? <UserCreateDialog roles={roles} trigger={<Button size="action" aria-label="إضافة موظف" className={plus}><Plus className="size-5" /></Button>} />
          : <Button size="action" aria-label="فريق جديد" className={plus} onClick={() => setEditing("new")}><Plus className="size-5" /></Button>)}
      </header>

      {/* التبويبان (والبحث والشرائح في «الموظفين») ثابتة أسفل الشريط العلوي أثناء التمرير */}
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-30 -mx-4 mt-3 bg-background/90 px-4 pt-2 pb-2 backdrop-blur-xl md:-mx-6 md:px-6">
        <SegmentedControl variant="compact" label="عرض فريق العمل" value={tab} onChange={setTab} className="mt-2"
          options={[{ value: "people", label: "الموظفين" }, { value: "teams", label: "الفرق" }]} />
        {tab === "people" && (
          <>
            <label className="mt-2 flex items-center gap-2 rounded-xl bg-muted/50 px-4 py-2 focus-within:ring-2 focus-within:ring-primary/30">
              <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="sr-only">بحث في فريق العمل بالاسم أو الدور أو الجوال</span>
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم أو الجوال"
                className="min-h-7 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground" />
            </label>
            <div role="group" aria-label="تصفية حسب التخصص" className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
              {chips.map((c) => (
                <button key={c.key} type="button" aria-pressed={filter === c.key} onClick={() => setFilter(c.key)}
                  className={cn("press-feedback inline-flex min-h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-medium transition-colors",
                    filter === c.key ? "bg-primary text-white" : "bg-muted text-muted-foreground hover:text-foreground")}>
                  {c.label}<span className={cn("tabular-nums", filter === c.key ? "text-white/75" : "text-muted-foreground/70")}>{c.n}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {tab === "people" ? (
        shown.length === 0
          ? <Empty text={q || filter !== "all" ? "لا يوجد موظف مطابق" : "لا يوجد موظفون بعد"} />
          : <ul aria-label="الموظفون" className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">{shown.map((m) => <SquareCard key={m.id} m={m} self={m.id === meId} subtitle={subtitleOf(m)} onOpen={() => setProfile(m)} />)}</ul>
      ) : (
        teams.length === 0
          ? <Empty text={canAdd ? "لا فرق بعد. أنشئ أول فريق بزر +" : "لا فرق بعد"} />
          : <ul aria-label="الفرق" className="mt-4 flex flex-col gap-4">{teams.map((t) => <TeamCard key={t.id} team={t} meId={meId} onEdit={canAdd ? () => setEditing(t) : undefined} onOpen={setProfile} />)}</ul>
      )}

      <ProfileDialog m={profile} self={profile?.id === meId} teams={teams} onClose={() => setProfile(null)}
        onEdit={profile && editable(profile) ? () => { setEditUser(editable(profile)!); setProfile(null); } : undefined} />
      {editUser && <UserEditDialog key={editUser.id} open onClose={() => setEditUser(null)} u={editUser} roles={roles} />}
      {canAdd && <TeamEditor key={`wt-${editing === "new" ? "new" : editing?.id ?? "closed"}`} team={editing} people={members} onClose={() => setEditing(null)} />}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <div className="mt-4 flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border/60 bg-secondary/20 py-10 text-center">
      <span aria-hidden="true" className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary"><UsersRound className="size-6" /></span>
      <p className="text-sm font-medium text-muted-foreground">{text}</p>
    </div>
  );
}

/** صورة الحروف مع نقطة الاتصال (أخضر = نشط خلال آخر 10 دقائق) */
function Avatar({ m, size = "md" }: { m: TeamMember; size?: "lg" | "md" | "sm" }) {
  return (
    // inline-flex: خارج صف مرن (البطاقة المربعة) يبقى الغلاف بحجم الدائرة، فتلتصق النقطة بأسفلها يميناً
    <span className="relative inline-flex shrink-0">
      <span aria-hidden="true" className={cn("flex items-center justify-center rounded-full font-bold", size === "lg" ? "size-16 text-2xl" : size === "md" ? "size-12 text-lg" : "size-10 text-base", avatarTone(m.id))}>{nameInitial(m.name)}</span>
      <span className={cn("absolute rounded-full ring-2 ring-card", size === "lg" ? "right-0 bottom-0 size-4" : "-right-0.5 -bottom-0.5", size === "md" ? "size-3.5" : size === "sm" ? "size-3" : "", m.online ? "bg-green-500" : "bg-slate-300")}
        role="img" aria-label={m.online ? "متصل الآن" : "غير متصل"} title={m.online ? "متصل الآن" : "غير متصل"} />
    </span>
  );
}

/**
 * الاتصال وواتساب بالرقم الحقيقي؛ بلا رقم يظهر الزران معطّلين.
 * xs (البطاقات المربعة): دائرة 32px ومساحة لمس 44px بطبقة شفافة حولها (بين الزرين 12px فلا تتداخل المساحتان)
 */
export function Contact({ m, size = "md" }: { m: { name: string; phone: string }; size?: "md" | "xs" }) {
  const tel = telNumber(m.phone), wa = waNumber(m.phone);
  const action = cn("press-feedback relative flex shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
    size === "md" ? "size-10" : "size-8 after:absolute after:-inset-1.5 after:content-['']");
  const icon = size === "md" ? "size-[18px]" : "size-4";
  const off = cn(action, "cursor-not-allowed bg-muted text-muted-foreground/50");
  return (
    <div className={cn("flex shrink-0 items-center", size === "md" ? "gap-2" : "w-full justify-center gap-3")}>
      {tel
        ? <a href={`tel:${tel}`} aria-label={`اتصال بـ ${m.name}`} className={cn(action, "bg-blue-50 text-blue-500 hover:bg-blue-100")}><Phone aria-hidden="true" className={icon} /></a>
        : <span aria-label={`لا يوجد جوال لـ ${m.name}`} role="img" className={off}><Phone aria-hidden="true" className={icon} /></span>}
      {wa
        ? <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={`واتساب ${m.name}`} className={cn(action, "bg-green-50 text-green-500 hover:bg-green-100")}><MessageCircle aria-hidden="true" className={icon} /></a>
        : <span aria-label={`لا يوجد واتساب لـ ${m.name}`} role="img" className={off}><MessageCircle aria-hidden="true" className={icon} /></span>}
    </div>
  );
}

// المهنة أولاً (مهندس كهرباء…)، وإلا التخصص؛ ثم الدور
const subtitleOf = (m: TeamMember) => [m.jobTitle || (m.specialty && SPECIALTY_LABEL[m.specialty]), m.role].filter(Boolean).join(" · ");
const you = <span className="ms-1.5 text-xs font-normal text-muted-foreground">(أنت)</span>;

/**
 * بطاقة موظف مربعة (عمودان على الجوال): الصورة في الأعلى، ثم الاسم والدور، والاتصال في الأسفل.
 * bare: داخل بطاقة الفريق بخلفية رمادية خفيفة بلا إطار (بطاقة بإطار داخل بطاقة بإطار ثقيلة)
 */
function SquareCard({ m, self, subtitle, bare = false, onOpen }: { m: TeamMember; self: boolean; subtitle: string; bare?: boolean; onOpen: () => void }) {
  return (
    <li className={cn("relative flex min-w-0 flex-col items-center text-center transition-colors has-[button[data-open]:focus-visible]:ring-2 has-[button[data-open]:focus-visible]:ring-primary/40", bare ? "rounded-xl bg-secondary/30 p-3 hover:bg-secondary/50" : "rounded-2xl border border-border/60 bg-card p-4 hover:bg-secondary/20")}>
      <span className="mb-2"><Avatar m={m} size="lg" /></span>
      {/* الاسم زر يغطي البطاقة كلها فيفتح الملف؛ زرا الاتصال فوقه (z-10) فيعملان مباشرة */}
      <button type="button" data-open onClick={onOpen} className="line-clamp-1 w-full cursor-pointer text-sm font-bold outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-['']" aria-label={`ملف ${m.name}`}>{m.name}</button>
      <p className="mb-3 line-clamp-1 w-full text-xs text-muted-foreground">{self ? "أنت · " : ""}{subtitle || "—"}</p>
      <div className="relative z-10 mt-auto w-full"><Contact m={m} size="xs" /></div>
    </li>
  );
}

/** ملف الموظف في نافذة: البطاقة الكبيرة بأرقام إنجازه الحقيقية، و«مراسلة» عبر واتساب (أو اتصال إن لم يوجد) */
function ProfileDialog({ m, self, teams, onClose, onEdit }: { m: TeamMember | null; self: boolean; teams: WorkTeam[]; onClose: () => void; onEdit?: () => void }) {
  const wa = m ? waNumber(m.phone) : null, tel = m ? telNumber(m.phone) : "";
  // فرقه: مشرفاً أو عضواً (بدوره فيها)
  const mine = m ? teams.flatMap((t) => (t.supervisor?.id === m.id ? [{ name: t.name, lead: true, role: "" }] : t.members.filter((x) => x.id === m.id).map((x) => ({ name: t.name, lead: false, role: x.teamRole })))) : [];
  // المهنة من ملفه، وإلا دوره المكتوب في فريق، وإلا تخصصه
  const job = m?.jobTitle || mine.find((x) => x.role)?.role || (m?.specialty ? SPECIALTY_LABEL[m.specialty] : "");
  return (
    <Dialog open={m !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent dir="rtl" className="max-w-sm overflow-y-auto overscroll-contain border-0 bg-transparent p-0 shadow-none" showCloseButton={false}>
        <DialogTitle className="sr-only">{m ? `ملف ${m.name}` : "ملف الموظف"}</DialogTitle>
        <DialogDescription className="sr-only">بيانات الموظف وأرقام إنجازه ووسائل التواصل معه</DialogDescription>
        {m && (
          <EmployeeProfileCard name={m.name} initial={nameInitial(m.name)} tone={PORTRAIT[toneIndex(m.id)]}
            bio={[m.role, self ? "(أنت)" : ""].filter(Boolean).join(" ")}
            chips={[
              { icon: Briefcase, label: "المهنة", value: job || "لم تُحدَّد", muted: !job },
              { icon: UsersRound, label: "الفريق", value: mine.length ? mine.map((x) => (x.lead ? `${x.name} (مشرف)` : x.name)).join("، ") : "لم يُضَف لفريق", muted: mine.length === 0 },
            ]}
            verified={!!m.phone && !!m.jobTitle} verifiedLabel="ملف مكتمل (الجوال والمهنة)" onEdit={onEdit}
            status={m.online && <span className="inline-flex items-center gap-1.5 rounded-full bg-white/85 px-2.5 py-1 text-xs font-semibold text-green-700 backdrop-blur"><span aria-hidden="true" className="size-2 rounded-full bg-green-500" />متصل الآن</span>}
            stats={[
              { icon: CalendarCheck, value: m.visitsDone, label: "زيارات دورية أنجزها" },
              { icon: ListChecks, value: m.tasksDone, label: "مهام أنجزها" },
            ]}
            action={wa
              ? <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className={profileActionClass}>مراسلة +</a>
              : tel ? <a href={`tel:${tel}`} className={profileActionClass}>اتصال +</a>
              : <span className={cn(profileActionClass, "cursor-not-allowed opacity-50")} aria-disabled="true">بلا رقم</span>} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** بطاقة فريق: الاسم وعدد أعضائه، ثم المشرف بخلفية مميزة وتاج، ثم الأعضاء بأدوارهم في الفريق */
function TeamCard({ team, meId, onEdit, onOpen }: { team: WorkTeam; meId: string; onEdit?: () => void; onOpen: (m: TeamMember) => void }) {
  const total = team.members.length + (team.supervisor ? 1 : 0);
  return (
    <li className="rounded-2xl border border-border/60 bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-lg font-bold text-primary">{team.name}</h2>
          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">{membersCount(total)}</span>
        </div>
        {onEdit && (
          <button type="button" onClick={onEdit} aria-label={`تعديل ${team.name}`}
            className="press-feedback flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground">
            <Pencil className="size-4" />
          </button>
        )}
      </div>
      <div className="my-3 border-t border-border/50" />

      <p className="mb-1.5 px-1 text-xs font-semibold text-muted-foreground">مشرف الفريق</p>
      {team.supervisor ? (
        <div className="mb-2 flex items-center justify-between gap-3 rounded-xl bg-amber-50 p-2">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar m={team.supervisor} />
            <div className="min-w-0">
              {/* الاسم بالعرض كله، وشارة «مشرف» بتاجها في سطر الدور تحته (لا يُقص الاسم بجانب الشارة) */}
              <p className="line-clamp-1 font-bold">{team.supervisor.name}{team.supervisor.id === meId && you}</p>
              <p className="mt-0.5 flex min-w-0 items-center gap-1.5">
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800"><Crown aria-hidden="true" className="size-3" />مشرف</span>
                <span className="truncate text-xs text-muted-foreground">{subtitleOf(team.supervisor)}</span>
              </p>
            </div>
          </div>
          <Contact m={team.supervisor} />
        </div>
      ) : <p className="mb-2 rounded-xl bg-secondary/40 px-3 py-2.5 text-sm text-muted-foreground">لم يُحدَّد مشرف</p>}

      <p className="mt-3 mb-1 px-1 text-xs font-semibold text-muted-foreground">أعضاء الفريق</p>
      {team.members.length === 0
        ? <p className="px-1 py-2 text-sm text-muted-foreground">لا أعضاء بعد</p>
        : (
          <ul aria-label={`أعضاء ${team.name}`} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {/* مهنة العضو من ملفه (تبقى محدّثة)؛ الدور المكتوب قديماً في الفريق احتياط لمن لا مهنة له */}
            {team.members.map((m) => <SquareCard key={m.id} m={m} self={m.id === meId} subtitle={m.jobTitle || m.teamRole || subtitleOf(m)} bare onOpen={() => onOpen(m)} />)}
          </ul>
        )}
    </li>
  );
}

/** إنشاء فريق أو تعديله (لمن يدير المستخدمين): الاسم، والمشرف، والأعضاء بأدوارهم. الحفظ يستبدل قائمة الأعضاء كاملة */
function TeamEditor({ team, people, onClose }: { team: WorkTeam | "new" | null; people: TeamMember[]; onClose: () => void }) {
  const router = useRouter();
  const editing = team && team !== "new" ? team : null;
  const [name, setName] = useState(editing?.name ?? "");
  const [supervisorId, setSupervisorId] = useState(editing?.supervisor?.id ?? "");
  const [rows, setRows] = useState<{ userId: string; teamRole: string }[]>(editing?.members.map((m) => ({ userId: m.id, teamRole: m.teamRole })) ?? []);
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const taken = new Set([supervisorId, ...rows.map((r) => r.userId)].filter(Boolean));
  const free = (current: string) => people.filter((p) => p.id === current || !taken.has(p.id));
  // المهنة تُملأ تلقائياً من ملف الموظف المختار (للقراءة فقط)؛ تُعدَّل من «تعديل المستخدم» في الإدارة
  const jobOf = (userId: string) => people.find((p) => p.id === userId)?.jobTitle ?? "";

  async function save() {
    setBusy("save"); setErr(null);
    try {
      const body = { name, supervisorId: supervisorId || null, members: rows.filter((r) => r.userId).map((r) => ({ userId: r.userId, teamRole: jobOf(r.userId) })) };
      await (editing ? api(`/api/work-teams/${editing.id}`, "PATCH", body) : api("/api/work-teams", "POST", body));
      toast.success(editing ? "حُفظ الفريق" : "أُنشئ الفريق");
      onClose(); router.refresh();
    } catch (x) { setErr((x as Error).message); } finally { setBusy(null); }
  }
  async function remove() {
    if (!editing) return;
    setBusy("delete"); setErr(null);
    try { await api(`/api/work-teams/${editing.id}`, "DELETE"); toast.success("حُذف الفريق"); onClose(); router.refresh(); }
    catch (x) { setErr((x as Error).message); setBusy(null); }
  }

  return (
    <Dialog open={team !== null} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md" closeDisabled={!!busy}>
        <DialogHeader className="px-6 pt-6 pb-4">
          <DialogTitle className="text-xl font-bold">{editing ? "تعديل الفريق" : "فريق جديد"}</DialogTitle>
          <DialogDescription>المشرف والأعضاء من الموظفين الفعّالين، ومهنة كل عضو تظهر من ملفه تلقائياً.</DialogDescription>
        </DialogHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <DialogBody className="space-y-4 px-6 pb-2">
            <div>
              <label htmlFor="wt-name" className="mb-1.5 block text-sm font-medium">اسم الفريق</label>
              <input id="wt-name" className={fieldClassName} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required autoFocus placeholder="مثال: فريق الطوارئ" />
            </div>
            <div>
              <label htmlFor="wt-sup" className="mb-1.5 block text-sm font-medium">مشرف الفريق</label>
              <select id="wt-sup" className={fieldClassName} value={supervisorId} onChange={(e) => setSupervisorId(e.target.value)}>
                <option value="">بلا مشرف</option>
                {free(supervisorId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1.5 text-sm font-medium">الأعضاء</legend>
              {rows.map((r, i) => (
                <div key={i} className="flex items-center gap-2">
                  <select aria-label={`العضو ${i + 1}`} className={cn(fieldClassName, "min-w-0 flex-1")} value={r.userId}
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, userId: e.target.value } : x)))}>
                    <option value="">اختر موظفاً</option>
                    {free(r.userId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                  <input aria-label={`مهنة العضو ${i + 1}`} readOnly tabIndex={-1} title="تُملأ من ملف الموظف"
                    className={cn(fieldClassName, "w-32 shrink-0 cursor-not-allowed truncate bg-muted/50 text-muted-foreground focus-visible:ring-0")}
                    value={r.userId ? jobOf(r.userId) || "غير محدد" : ""} />
                  <button type="button" aria-label={`إزالة العضو ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}
                    className="press-feedback flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><X className="size-4" /></button>
                </div>
              ))}
              <button type="button" onClick={() => setRows([...rows, { userId: "", teamRole: "" }])} disabled={free("").length === 0}
                className="press-feedback inline-flex min-h-10 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-primary hover:bg-primary/5 disabled:opacity-40">
                <Plus className="size-4" />إضافة عضو
              </button>
            </fieldset>
            {err && <p role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="flex shrink-0 flex-col gap-2 px-6 pt-3 pb-6">
            <Button type="submit" disabled={!!busy || !name.trim()} className="h-11 w-full rounded-xl text-base font-bold">
              {busy === "save" && <Loader2 data-icon="inline-start" className="animate-spin" />}{busy === "save" ? "جارٍ الحفظ…" : editing ? "حفظ التعديلات" : "إنشاء الفريق"}
            </Button>
            {editing && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button type="button" disabled={!!busy} className="press-feedback flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-red-50 font-medium text-red-600 hover:bg-red-100 disabled:opacity-50">
                    <Trash2 className="size-4" />حذف الفريق
                  </button>
                </AlertDialogTrigger>
                <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
                  <AlertDialogTitle className="text-lg font-bold">حذف «{editing.name}»؟</AlertDialogTitle>
                  <AlertDialogDescription className="text-sm text-muted-foreground">يُحذف الفريق وقائمة أعضائه، ولا يتأثر حساب أي موظف.</AlertDialogDescription>
                  <div className="flex flex-col gap-2">
                    <Button type="button" size="lg" disabled={!!busy} onClick={() => void remove()} className="min-h-11 w-full rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700">
                      {busy === "delete" ? "جارٍ الحذف…" : "حذف الفريق"}
                    </Button>
                    <AlertDialogCancel asChild><Button type="button" variant="secondary" size="lg" className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
                  </div>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
