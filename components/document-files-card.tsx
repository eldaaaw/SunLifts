"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, Download, Eye, FileText, Files, Loader2, MessageCircle, UserRound } from "lucide-react";
import { DocumentViewerModal, type ViewerFile } from "@/components/document-viewer-modal";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { ShareStatus, useShare } from "@/components/share-buttons";
import { fileNameFromHeader } from "@/lib/file-name";

/** href: ملف بعنوان خاص (خطاب إخلاء مسؤولية محفوظ) بدل أجزاء الوثيقة */
type FileRow = { key: string; label: string; hint?: string; internal?: boolean; href?: (mode: "full" | "clean") => string };

// الزر 32px دائري ومساحة اللمس 44px؛ الأيقونة وحدها تتبدّل (تحميل ← دوّار ← علامة صح) فلا يتحرك الصف
const iconBtn = "relative flex size-8 cursor-pointer items-center justify-center rounded-full bg-secondary/50 text-primary transition-colors hover:bg-secondary after:absolute after:-inset-1.5 after:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/**
 * تحميل مع تغذية راجعة: الخادم يولّد الـ PDF عند الطلب (ثوانٍ)، فيُجلب الملف هنا ثم يُحفظ باسمه من الخادم،
 * والزر يعرض التقدّم ثم علامة نجاح 3 ثوانٍ. الرابط href يبقى احتياطاً (فتح في تبويب جديد، أو بلا JavaScript).
 */
function DownloadButton({ href, label }: { href: string; label: string }) {
  const [state, setState] = useState<"idle" | "downloading" | "done">("idle");
  const reset = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reset.current), []);

  async function download(e: React.MouseEvent<HTMLAnchorElement>) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;   // فتح في تبويب/نافذة جديدة: كما يريد المستخدم
    e.preventDefault();
    if (state === "downloading") return;
    clearTimeout(reset.current);
    setState("downloading");
    try {
      const res = await fetch(href);
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "فشل تحميل الملف");
      const name = fileNameFromHeader(res.headers.get("Content-Disposition"), `${label}.pdf`);
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setState("done");
      toast.success("تم تحميل الملف بنجاح");
      reset.current = setTimeout(() => setState("idle"), 3000);
    } catch (x) {
      setState("idle");
      toast.error(x instanceof Error && x.message !== "Failed to fetch" ? x.message : "فشل تحميل الملف");
    }
  }

  const busy = state === "downloading";
  return (
    <a href={href} download onClick={download} aria-disabled={busy || undefined} aria-busy={busy || undefined}
      aria-label={busy ? `جارٍ تحميل ${label}` : state === "done" ? `تم تحميل ${label}` : `تحميل ${label}`} title="تحميل"
      className={`${iconBtn} ${busy ? "pointer-events-none cursor-wait" : ""}`}>
      {busy ? <Loader2 aria-hidden="true" className="size-4 animate-spin text-muted-foreground" />
        : state === "done" ? <Check aria-hidden="true" className="size-4 text-green-500" />
        : <Download aria-hidden="true" className="size-4" />}
    </a>
  );
}

/**
 * بطاقة واحدة للإرسال والملفات: إرسال نسخة العميل عبر واتساب، ثم قائمة ملفات الوثيقة ومرفقاتها،
 * لكل ملف زر تحميل واحد يفتح خياراته (PDF رسمي / المحتوى فقط).
 */
/**
 * «تحميل المشاهد والتقرير»: المرفقات المفعّلة (مشهد والتزام، شهادة إنزال مصعد، التقرير الفني) في ملف PDF واحد
 * يرسمه المحرك برسم واحد (part=reports، كالملف المجمّع). الزر يعرض التحميل حتى يصل الملف ثم يُحفظ باسمه الثابت.
 */
function ReportsDownloadButton({ href }: { href: string }) {
  const [busy, setBusy] = useState(false);
  async function download() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(href);
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "تعذّر تجهيز الملف");
      const name = fileNameFromHeader(res.headers.get("Content-Disposition"), "reports_and_certificates.pdf");
      const url = URL.createObjectURL(await res.blob());
      const a = Object.assign(document.createElement("a"), { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      toast.success("تم تحميل المشاهد والتقرير");
    } catch (x) { toast.error((x as Error).message, { duration: 6000 }); }
    finally { setBusy(false); }
  }
  return (
    <Button type="button" variant="outline" size="sm" className="rounded-full" disabled={busy} aria-busy={busy || undefined} onClick={() => void download()}>
      {busy ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Download data-icon="inline-start" />}
      {busy ? "جارٍ التجهيز…" : "تحميل المشاهد والتقرير"}
    </Button>
  );
}

export function DocumentFilesCard({ id, docType, status, attachments, disclaimers = [], claims = [], agentName, agents, internalPdf, canExport = true }: {
  id: string; docType: "contract" | "quote"; status: "draft" | "confirmed" | "superseded";
  attachments: { key: string; label: string }[];
  /** خطابات إخلاء المسؤولية المحفوظة في أرشيف العقد (الأحدث أولاً) */
  disclaimers?: { id: string; serials: string[]; issueDate: string }[];
  /** خطابات المطالبات المالية (من السجل المالي للعقد؛ لمن يدير السداد) */
  claims?: { id: string; label: string; hint: string }[];
  agentName?: string; agents?: { id: string; name: string }[]; internalPdf: boolean;
  /** تحميل ملفات الوثيقة PDF (صلاحية التصدير)؛ بدونها تبقى المطالبات والإخلاءات حسب صلاحياتها */
  canExport?: boolean;
}) {
  const share = useShare();
  const [agentId, setAgentId] = useState("");
  const [viewing, setViewing] = useState<ViewerFile | null>(null);
  const isContract = docType === "contract";
  const canShare = status === "confirmed" && canExport;
  const exported = status !== "draft";
  if (!canShare && !exported) return null;
  if (!canExport && claims.length === 0 && disclaimers.length === 0) return null;

  const pdf = (part: string, mode: "full" | "clean") => `/api/documents/${id}/pdf?mode=${mode}&part=${part}`;
  const docFiles: FileRow[] = !canExport ? [] : [
    { key: "contract", label: isContract ? "العقد" : "عرض السعر", hint: isContract ? "الوثيقة الأساسية" : "نسخة العميل بسعر البيع" },
    ...attachments.map((a) => ({ key: a.key, label: a.label })),
    ...(attachments.length ? [{ key: "bundle", label: "العقد مع كل المرفقات", hint: "ملف واحد" }] : []),
    ...(internalPdf ? [{ key: "internal", label: "النسخة الداخلية", hint: "بالتكلفة والربح · لا تُرسل للعميل", internal: true }] : []),
  ];
  const files: FileRow[] = [
    ...docFiles,
    ...claims.map((c): FileRow => ({
      key: `claim-${c.id}`, label: `مطالبة مالية · ${c.label}`, hint: c.hint,
      href: (mode) => `/api/invoices/${c.id}/pdf?mode=${mode}`,
    })),
    ...disclaimers.map((d): FileRow => ({
      key: `disclaimer-${d.id}`, label: `إخلاء مسؤولية · ${d.serials.join("، ")}`, hint: d.issueDate.replaceAll("-", "/"),
      href: (mode) => `/api/disclaimers/${d.id}/pdf?mode=${mode}`,
    })),
  ];
  const showAgent = isContract ? !!agentName : !!agents?.length;
  // الملف الأساسي لكل صف: النسخة الرسمية، والداخلية بلا ورق رسمي
  const main = (f: FileRow) => (f.href ? f.href("full") : f.internal ? pdf("internal", "clean") : pdf(f.key, "full"));

  return (
    <section aria-labelledby="files-h" className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
      <h2 id="files-h" className="text-lg font-bold">{canShare ? "الإرسال والملفات" : "الملفات"}</h2>

      {canShare && (
        <div className="mt-4 space-y-3">
          <ul className="divide-y divide-border/50 overflow-hidden rounded-xl bg-secondary/50">
            <li className="flex flex-wrap items-center gap-3 px-4 py-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-green-100 text-green-700"><MessageCircle aria-hidden="true" className="size-[18px]" /></span>
              <span className="min-w-0 flex-1"><span className="block font-medium">العميل</span><span className="block text-xs text-muted-foreground">واتساب · رابط لنسخة العميل صالح 7 أيام</span></span>
              <Button type="button" variant="secondary" className="min-h-11 rounded-xl bg-white shadow-sm ring-1 ring-black/5" disabled={share.busy !== null} onClick={() => share.send("client", "card")}>
                {share.busy === "client" ? "جارٍ التجهيز…" : "إرسال"}
              </Button>
            </li>
            {showAgent && (
              <li className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky-100 text-sky-700"><UserRound aria-hidden="true" className="size-[18px]" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">المندوب{isContract && agentName ? `: ${agentName}` : ""}</span>
                  {!isContract && (
                    <>
                      <label htmlFor="sh-agent" className="sr-only">اختر المندوب</label>
                      <Select id="sh-agent" className="mt-1.5 min-h-10 max-w-60 text-sm" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
                        <option value="">اختر المندوب</option>
                        {agents!.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </Select>
                    </>
                  )}
                </span>
                <Button type="button" variant="secondary" className="min-h-11 rounded-xl bg-white shadow-sm ring-1 ring-black/5" disabled={share.busy !== null || (!isContract && !agentId)} onClick={() => share.send("agent", "card", agentId)}>
                  {share.busy === "agent" ? "جارٍ التجهيز…" : "إرسال"}
                </Button>
              </li>
            )}
          </ul>
          <ShareStatus from="card" />
          <p className="text-xs text-muted-foreground">لا تُرسَل النسخة الداخلية (التكلفة والربح) ولا المرفقات؛ المستلم يفتح الرابط بلا حساب.</p>
        </div>
      )}

      {exported && files.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-muted-foreground">الملفات</h3>
            {/* المرفقات المفعّلة وحدها في ملف واحد؛ الصفوف تبقى للمعاينة السريعة لكل منها */}
            {isContract && canExport && attachments.length > 0 && <ReportsDownloadButton href={pdf("reports", "full")} />}
          </div>
          <ul className="divide-y divide-border/50">
            {files.map((f) => (
              <li key={f.key} className="flex items-center gap-3 py-2.5">
                <span aria-hidden="true" className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${f.internal ? "bg-red-50 text-red-600" : "bg-red-50 text-red-500"}`}>
                  {f.key === "bundle" ? <Files className="size-5" /> : <FileText className="size-5" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{f.label}</span>
                  <span className="block truncate text-xs text-muted-foreground">PDF{f.hint ? ` · ${f.hint}` : ""}</span>
                </span>
                {/* المعاينة والتحميل متجاوران؛ الزر 32px ومساحة اللمس 44px */}
                <div className="flex shrink-0 items-center gap-2">
                  <button type="button" aria-label={`معاينة ${f.label}`} title="معاينة" className={iconBtn}
                    onClick={() => setViewing({
                      title: f.label, hint: f.hint, kind: "pdf",
                      src: `${main(f)}&inline=1`,
                      downloads: f.internal ? [{ label: "تحميل", href: main(f) }] : [{ label: "PDF رسمي", href: main(f) }, { label: "المحتوى فقط", href: f.href ? f.href("clean") : pdf(f.key, "clean") }],
                    })}>
                    <Eye aria-hidden="true" className="size-4" />
                  </button>
                  {/* تحميل مباشر بنقرة واحدة للنسخة الرسمية؛ «المحتوى فقط» من نافذة المعاينة */}
                  <DownloadButton href={main(f)} label={f.label} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      <DocumentViewerModal file={viewing} onClose={() => setViewing(null)} />
    </section>
  );
}
