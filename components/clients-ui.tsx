"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Ban, Ellipsis, FileText, GitMerge, ImageIcon, NotebookPen, Pencil, ShieldCheck, Trash2, TriangleAlert, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { dangerFieldClassName, fieldClassName } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle,
  Dialog, DialogBody, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
  return json;
}
const Err = ({ m }: { m: string | null }) => (m ? <p role="alert" className="text-sm text-red-700">{m}</p> : null);
const lbl = "mb-1.5 block text-sm font-medium";

type C = { id: string; name: string; vatNumber: string; address: string; contactPerson: string; phone: string; email: string; notes: string; blacklisted: { at: string; by: string; reason: string } | null };
type Other = { id: string; name: string; phone: string };

/**
 * قائمة «المزيد» في ملف العميل: التعديل والملاحظات أولاً، ثم الدمج والحذف باللون الأحمر،
 * والحظر في الأسفل للمدير فقط (manager). الخادم يتحقق من المدير والرقم السري مرة أخرى.
 */
export function ClientActionsMenu({ client, others, docsCount, manager }: { client: C; others: Other[]; docsCount: number; manager: boolean }) {
  const [dialog, setDialog] = useState<"edit" | "notes" | "merge" | "delete" | "blacklist" | null>(null);
  const close = () => setDialog(null);
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label="المزيد من الإجراءات" className="press-feedback flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-foreground shadow-sm ring-1 ring-black/5 hover:bg-secondary data-[state=open]:bg-secondary">
            <Ellipsis className="size-5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={() => setDialog("edit")}><Pencil />تعديل البيانات</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("notes")}><NotebookPen />{client.notes ? "تعديل الملاحظات" : "إضافة ملاحظات"}</DropdownMenuItem>
          {others.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setDialog("merge")}><GitMerge />دمج العميل…</DropdownMenuItem>
            </>
          )}
          {manager && (
            <>
              <DropdownMenuSeparator />
              {client.blacklisted
                ? <DropdownMenuItem onSelect={() => setDialog("blacklist")}><ShieldCheck />رفع الحظر…</DropdownMenuItem>
                : <DropdownMenuItem variant="destructive" onSelect={() => setDialog("blacklist")}><Ban />إضافة للقائمة السوداء…</DropdownMenuItem>}
            </>
          )}
          {/* الحذف آخر القائمة ودائماً ظاهر: الخادم يرفض (برسالة في تنبيه) إن كان للعميل وثائق أو مبانٍ أو سجل مالي */}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}><Trash2 />حذف العميل…</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EditDialog open={dialog === "edit"} onClose={close} client={client} />
      <NotesDialog open={dialog === "notes"} onClose={close} client={client} />
      {manager && <BlacklistDialog open={dialog === "blacklist"} onClose={close} client={client} />}
      {others.length > 0 && <MergeDialog open={dialog === "merge"} onClose={close} client={client} others={others} docsCount={docsCount} />}
      <DeleteDialog open={dialog === "delete"} onClose={close} client={client} />
    </>
  );
}

function EditDialog({ open, onClose, client }: { open: boolean; onClose: () => void; client: C }) {
  const router = useRouter();
  const initial = { name: client.name, phone: client.phone, email: client.email, contactPerson: client.contactPerson, address: client.address, vatNumber: client.vatNumber };
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await call(`/api/clients/${client.id}`, "PATCH", v); onClose(); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  const opt = <span className="text-xs font-normal text-muted-foreground">(اختياري)</span>;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) { if (o) { setV(initial); setErr(null); } else onClose(); } }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] rounded-3xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">تعديل بيانات العميل</DialogTitle>
          <DialogDescription>التعديل ينعكس على كل وثائق هذا العميل، ومنها العقود المعتمدة.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogBody className="-mx-1 space-y-4 px-1 pb-1">
            <div><label className={lbl} htmlFor="ce-name">اسم العميل</label><input id="ce-name" required className={fieldClassName} value={v.name} onChange={set("name")} /></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className={lbl} htmlFor="ce-phone">الجوال {opt}</label><input id="ce-phone" type="tel" inputMode="tel" dir="ltr" className={`${fieldClassName} text-right`} value={v.phone} onChange={set("phone")} /></div>
              <div><label className={lbl} htmlFor="ce-email">البريد {opt}</label><input id="ce-email" type="email" dir="ltr" className={`${fieldClassName} text-right`} value={v.email} onChange={set("email")} /></div>
              <div><label className={lbl} htmlFor="ce-contact">الشخص المسؤول {opt}</label><input id="ce-contact" className={fieldClassName} value={v.contactPerson} onChange={set("contactPerson")} /></div>
              <div><label className={lbl} htmlFor="ce-vat">الرقم الضريبي {opt}</label><input id="ce-vat" dir="ltr" inputMode="numeric" className={`${fieldClassName} text-right`} value={v.vatNumber} onChange={set("vatNumber")} /></div>
            </div>
            <div><label className={lbl} htmlFor="ce-address">العنوان {opt}</label><input id="ce-address" className={fieldClassName} value={v.address} onChange={set("address")} /></div>
            <Err m={err} />
          </DialogBody>
          <DialogFooter className="sm:flex-col">
            <Button type="submit" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-bold">{busy ? "جارٍ الحفظ…" : "حفظ التعديلات"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** ملاحظات داخلية للفريق: لا تظهر في العقود ولا العروض */
function NotesDialog({ open, onClose, client }: { open: boolean; onClose: () => void; client: C }) {
  const router = useRouter();
  const [notes, setNotes] = useState(client.notes);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await call(`/api/clients/${client.id}/notes`, "PUT", { notes }); onClose(); router.refresh(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) { if (o) { setNotes(client.notes); setErr(null); } else onClose(); } }}>
      <DialogContent dir="rtl" className="max-h-[90dvh] rounded-3xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">{client.notes ? "ملاحظات العميل" : "إضافة ملاحظات"}</DialogTitle>
          <DialogDescription>ملاحظات داخلية للفريق، لا تظهر في العقود ولا عروض الأسعار.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogBody className="-mx-1 space-y-2 px-1 pb-1">
            <label className="sr-only" htmlFor="cn-notes">الملاحظات</label>
            <Textarea id="cn-notes" autoFocus maxLength={5000} rows={6} placeholder="مثال: يفضّل التواصل مساءً، والدفع عبر التحويل البنكي."
              className="min-h-36 rounded-xl border-border/50 bg-white px-3.5 py-3 text-base md:text-base" value={notes} onChange={(e) => setNotes(e.target.value)} />
            <p className="text-end text-xs tabular-nums text-muted-foreground">{notes.length} / 5000</p>
            <Err m={err} />
          </DialogBody>
          <DialogFooter className="sm:flex-col">
            <Button type="submit" size="lg" disabled={busy || notes.trim() === client.notes.trim()} className="min-h-11 w-full rounded-xl text-base font-bold">{busy ? "جارٍ الحفظ…" : "حفظ الملاحظات"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * الحظر: نافذة كاملة (السبب إلزامي، ومستندات إثبات اختيارية، ثم الرقم السري)، والزر معطّل حتى يُكتب السبب والرقم السري.
 * رفع الحظر: الرقم السري وحده. الرقم السري هو كلمة مرور حساب المدير نفسه، ويُتحقق منه في الخادم مع التنفيذ.
 */
function BlacklistDialog({ open, onClose, client }: { open: boolean; onClose: () => void; client: C }) {
  const router = useRouter();
  const block = !client.blacklisted;
  const [reason, setReason] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const reset = () => { setReason(""); setFiles([]); setPassword(""); setErr(null); };
  const ready = !!password && (!block || reason.trim() !== "");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setErr(null);
    const body = new FormData();
    body.set("password", password);
    body.set("blocked", block ? "1" : "0");
    if (block) { body.set("reason", reason); files.forEach((f) => body.append("files", f)); }
    try {
      const res = await fetch(`/api/clients/${client.id}/blacklist`, { method: "POST", body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "تعذّر تنفيذ العملية");
      reset(); onClose(); router.refresh();
    } catch (x) { setErr((x as Error).message); setPassword(""); } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) { reset(); onClose(); } }}>
      <DialogContent dir="rtl" overlayClassName="bg-black/40 backdrop-blur-sm" closeDisabled={busy}
        onInteractOutside={(e) => e.preventDefault()}
        className="max-h-[90dvh] gap-0 rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-md">
        <DialogHeader className="px-6 pt-6 pb-4">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className={`flex size-11 shrink-0 items-center justify-center rounded-full ${block ? "bg-red-50 text-red-600" : "bg-secondary text-foreground"}`}>
              {block ? <TriangleAlert className="size-5" /> : <ShieldCheck className="size-5" />}
            </span>
            <DialogTitle className="text-xl font-bold">{block ? "إضافة للقائمة السوداء" : "رفع الحظر"}</DialogTitle>
          </div>
          <DialogDescription className="leading-6">
            {block
              ? `سيُمنع إنشاء عقود أو عروض أسعار جديدة لـ«${client.name}». يتطلب هذا الإجراء صلاحيات مدير.`
              : `سيعود التعامل مع «${client.name}» طبيعياً، ويُحذف سبب الحظر ومستنداته.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="space-y-5 px-6 pb-2">
            {block && (
              <>
                <div>
                  <label className={lbl} htmlFor="bl-reason">سبب الحظر (ملاحظة الإدارة)</label>
                  <Textarea id="bl-reason" required autoFocus maxLength={2000} rows={4} disabled={busy} value={reason} onChange={(e) => setReason(e.target.value)}
                    placeholder="مثال: تأخر في السداد أكثر من 6 أشهر رغم المطالبات."
                    className="min-h-28 rounded-xl border-0 bg-secondary/20 px-3.5 py-3 text-base ring-1 ring-black/5 focus-visible:border-0 focus-visible:ring-2 focus-visible:ring-red-500/30 md:text-base" />
                </div>
                <ProofDrop files={files} onChange={setFiles} disabled={busy} onError={setErr} />
              </>
            )}
            <div>
              <label className={lbl} htmlFor="bl-password">{block ? "أدخل الرقم السري لتأكيد الحظر" : "أدخل الرقم السري لتأكيد رفع الحظر"}</label>
              <input id="bl-password" type="password" autoComplete="current-password" autoFocus={!block} required dir="ltr" disabled={busy}
                aria-invalid={err ? true : undefined} aria-describedby={err ? "bl-error" : undefined}
                className={`${dangerFieldClassName} text-right`} value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            {err && <p id="bl-error" role="alert" className="text-sm text-red-700">{err}</p>}
          </DialogBody>
          <div className="flex shrink-0 flex-col gap-2 px-6 pt-3 pb-6">
            <Button type="submit" disabled={!ready || busy}
              className={`h-11 w-full rounded-xl text-base font-bold ${block ? "bg-destructive text-white hover:bg-destructive/90 disabled:bg-destructive/40" : ""}`}>
              {busy ? "جارٍ التحقق…" : block ? "تأكيد الحظر" : "رفع الحظر"}
            </Button>
            <DialogClose asChild><Button type="button" variant="secondary" disabled={busy} className="h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></DialogClose>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const PROOF_MAX_FILES = 3, PROOF_MAX_BYTES = 3 * 1024 * 1024;
const PROOF_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} ميجابايت` : `${Math.max(1, Math.round(n / 1024))} كيلوبايت`);

/** منطقة سحب وإفلات للمستندات، وتعمل بالنقر ولوحة المفاتيح أيضاً (الحقل الحقيقي داخل التسمية) */
function ProofDrop({ files, onChange, disabled, onError }: { files: File[]; onChange: (f: File[]) => void; disabled: boolean; onError: (m: string | null) => void }) {
  const [over, setOver] = useState(false);
  function add(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      if (!PROOF_TYPES.includes(f.type)) { onError(`«${f.name}»: الصيغة غير مدعومة (صور JPG أو PNG أو WebP، أو PDF)`); continue; }
      if (f.size > PROOF_MAX_BYTES) { onError(`«${f.name}»: الحجم أكبر من 3 ميجابايت`); continue; }
      if (next.length >= PROOF_MAX_FILES) { onError(`الحد ${PROOF_MAX_FILES} ملفات`); break; }
      if (!next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
    }
    onChange(next);
  }
  const full = files.length >= PROOF_MAX_FILES;
  return (
    <div>
      <p className={lbl} id="bl-proof-label">إرفاق مستند أو صور (اختياري)</p>
      {!full && (
        <label
          onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) { onError(null); add(e.dataTransfer.files); } }}
          className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border-2 border-dashed px-4 py-5 text-center transition-colors has-[input:focus-visible]:border-red-500/40 has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-red-500/20 ${over ? "border-red-400/60 bg-red-50/50" : "border-border/50 hover:bg-secondary/30"} ${disabled ? "pointer-events-none opacity-60" : ""}`}>
          <Upload aria-hidden="true" className="size-6 text-muted-foreground" strokeWidth={1.75} />
          <span className="text-sm font-medium">اسحب الملفات هنا أو <span className="text-primary">اختر من الجهاز</span></span>
          <span className="text-xs text-muted-foreground">صور أو PDF · حتى {PROOF_MAX_FILES} ملفات · 3 ميجابايت لكل ملف</span>
          <input type="file" multiple accept={PROOF_TYPES.join(",")} disabled={disabled} aria-labelledby="bl-proof-label" className="sr-only"
            onChange={(e) => { onError(null); add(e.target.files); e.target.value = ""; }} />
        </label>
      )}
      {files.length > 0 && (
        <ul className={`${full ? "" : "mt-2"} divide-y divide-black/5 rounded-2xl bg-secondary/40`}>
          {files.map((f, i) => (
            <li key={`${f.name}-${f.size}`} className="flex items-center gap-3 px-3 py-2">
              {f.type === "application/pdf" ? <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" /> : <ImageIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium" dir="auto">{f.name}</span>
                <span className="block text-xs text-muted-foreground">{kb(f.size)}</span>
              </span>
              <button type="button" disabled={disabled} onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label={`إزالة ${f.name}`}
                className="flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-black/5 hover:text-foreground">
                <X aria-hidden="true" className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** الدمج: اختيار العميل الذي يبقى بالبحث، ثم خطوة تأكيد صريحة (لا يمكن التراجع) */
function MergeDialog({ open, onClose, client, others, docsCount }: { open: boolean; onClose: () => void; client: C; others: Other[]; docsCount: number }) {
  const router = useRouter();
  const [into, setInto] = useState<Other | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  async function merge() {
    if (!into) return;
    setBusy(true); setErr(null);
    try { await call(`/api/clients/${client.id}/merge`, "POST", { intoId: into.id }); router.push(`/clients/${into.id}`); router.refresh(); }
    catch (x) { setErr((x as Error).message); setBusy(false); }
  }
  const docs = docsCount === 0 ? "لا وثائق له" : docsCount === 1 ? "وثيقته الوحيدة" : docsCount === 2 ? "وثيقتاه" : `وثائقه (${docsCount})`;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!busy) { if (o) { setInto(null); setConfirming(false); setErr(null); } else onClose(); } }}>
      <DialogContent dir="rtl" className="rounded-3xl sm:max-w-md"
        onEscapeKeyDown={(e) => { if ((e.target as HTMLElement | null)?.getAttribute?.("aria-expanded") === "true") e.preventDefault(); }}>
        <DialogHeader>
          <DialogTitle className="text-xl font-bold">دمج العميل</DialogTitle>
          <DialogDescription>للسجلات المكررة: تنتقل {docs} ومعايناته إلى العميل الذي تختاره، ثم يُحذف هذا السجل.</DialogDescription>
        </DialogHeader>
        <DialogBody className="-mx-1 space-y-4 px-1 pb-1">
          <div>
            <label className={lbl} htmlFor="merge-into">العميل الذي سيبقى</label>
            <Combobox id="merge-into" inline items={others} value={into} onChange={(o) => { setInto(o); setConfirming(false); }}
              getKey={(o) => o.id} getLabel={(o) => o.name} getSearchText={(o) => [o.name, o.phone]}
              placeholder="ابحث بالاسم أو الجوال" emptyText="لا يوجد عميل بهذا الاسم"
              renderItem={(o) => <span className="flex items-center justify-between gap-3"><span className="truncate">{o.name}</span>{o.phone && <bdi dir="ltr" className="shrink-0 text-xs tabular-nums text-muted-foreground">{o.phone}</bdi>}</span>} />
          </div>
          {confirming && into && (
            <div role="alert" className="rounded-xl bg-red-50 p-3.5 text-sm text-red-900">
              سيُدمج «<b>{client.name}</b>» في «<b>{into.name}</b>» ويُحذف السجل الحالي. البيانات الناقصة في «{into.name}» تُكمَّل من هذا السجل. <b>لا يمكن التراجع.</b>
            </div>
          )}
          <Err m={err} />
        </DialogBody>
        <DialogFooter className="sm:flex-col">
          {!confirming ? (
            <Button type="button" size="lg" disabled={!into} className="min-h-11 w-full rounded-xl text-base font-bold" onClick={() => setConfirming(true)}>متابعة</Button>
          ) : (
            <>
              <Button type="button" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700" onClick={() => void merge()}>{busy ? "جارٍ الدمج…" : "دمج نهائياً"}</Button>
              <Button type="button" variant="secondary" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-semibold" onClick={() => setConfirming(false)}>تراجع</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** تأكيد الحذف. رفض الخادم (وثائق، مبانٍ، سجل مالي) يُغلق النافذة ويظهر سببه في تنبيه */
function DeleteDialog({ open, onClose, client }: { open: boolean; onClose: () => void; client: C }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function del() {
    setBusy(true);
    try { await call(`/api/clients/${client.id}`, "DELETE"); toast.success(`حُذف العميل «${client.name}»`); router.push("/clients"); router.refresh(); }
    catch (x) { toast.error((x as Error).message, { duration: 6000 }); setBusy(false); onClose(); }
  }
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <AlertDialogContent dir="rtl" className="rounded-3xl sm:max-w-sm">
        <AlertDialogTitle className="text-lg font-bold">حذف العميل</AlertDialogTitle>
        <AlertDialogDescription className="text-sm text-muted-foreground">هل أنت متأكد من رغبتك في حذف هذا العميل نهائياً؟ لا يمكن التراجع عن هذا الإجراء.</AlertDialogDescription>
        <div className="flex flex-col gap-2">
          <Button type="button" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl bg-red-600 text-base font-bold text-white hover:bg-red-700" onClick={() => void del()}>{busy ? "جارٍ الحذف…" : "حذف"}</Button>
          <AlertDialogCancel asChild><Button type="button" variant="secondary" size="lg" disabled={busy} className="min-h-11 w-full rounded-xl text-base font-semibold">إلغاء</Button></AlertDialogCancel>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
