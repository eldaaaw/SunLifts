"use client";

import { useEffect, useState } from "react";
import { Download, FileWarning, LoaderCircle, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export type ViewerFile = { title: string; hint?: string; src: string; kind: "pdf" | "image"; downloads?: { label: string; href: string }[] };

/**
 * عارض الملفات: يفتح ملف PDF أو صورة داخل نافذة بلا تنزيل. يُجلب الملف أولاً ثم يُعرض،
 * فإن فشل توليده تظهر رسالة واضحة بدل نص خطأ داخل الإطار.
 */
export function DocumentViewerModal({ file, onClose }: { file: ViewerFile | null; onClose: () => void }) {
  return (
    <Dialog open={!!file} onOpenChange={(o) => { if (!o) onClose(); }}>
      {/* زر الإغلاق الافتراضي مطلق الموضع فيتراكب مع أزرار الرأس؛ نضع زرنا في آخر مجموعة الإجراءات بدلاً منه */}
      <DialogContent dir="rtl" overlayClassName="bg-black/40 backdrop-blur-sm" showCloseButton={false}
        className="flex h-[90dvh] w-full flex-col gap-0 overflow-hidden rounded-3xl border-0 bg-white p-0 shadow-2xl! sm:max-w-4xl">
        {file && (
          <>
            {/* العنوان في البداية (يمين)، والإجراءات ثم الإغلاق في النهاية (يسار)؛ على الشاشات الضيقة تنزل الإجراءات سطراً */}
            <DialogHeader className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-border/40 px-5 py-4 pe-5">
              <div className="min-w-0 flex-1">
                <DialogTitle className="truncate text-lg font-bold">{file.title}</DialogTitle>
                <DialogDescription className="truncate text-xs">{file.kind === "pdf" ? "PDF" : "صورة"}{file.hint ? ` · ${file.hint}` : ""}</DialogDescription>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                {file.downloads?.map((d) => (
                  // الأيقونة أول عنصر فتأتي يمين النص في RTL
                  <a key={d.href} href={d.href} download className="press-feedback inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-secondary/60 px-3.5 text-sm font-medium text-primary transition-colors hover:bg-secondary">
                    <Download aria-hidden="true" className="size-4 shrink-0" />{d.label}
                  </a>
                ))}
                <DialogClose asChild>
                  <button type="button" aria-label="إغلاق"
                    className="relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-secondary/50 text-foreground/70 transition-colors after:absolute after:-inset-1.5 after:content-[''] hover:bg-secondary hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
                    <X aria-hidden="true" className="size-4" />
                  </button>
                </DialogClose>
              </div>
            </DialogHeader>
            {/* إعادة التركيب لكل ملف: حالة تحميل جديدة ورابط مؤقت يُحرَّر عند الإغلاق */}
            <Viewer key={file.src} file={file} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Viewer({ file }: { file: ViewerFile }) {
  const [state, setState] = useState<{ url?: string; error?: string }>({});
  useEffect(() => {
    let alive = true, url: string | undefined;
    fetch(file.src, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "تعذّر فتح الملف");
        return res.blob();
      })
      .then((blob) => { url = URL.createObjectURL(blob); if (alive) setState({ url }); })
      .catch((e: Error) => { if (alive) setState({ error: e.message }); });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [file.src]);

  return (
    <div className="relative flex min-h-0 flex-1 items-center justify-center bg-secondary/40">
      {state.error ? (
        <div role="alert" className="flex max-w-sm flex-col items-center px-6 text-center">
          <FileWarning aria-hidden="true" className="size-8 text-muted-foreground/70" strokeWidth={1.5} />
          <p className="mt-3 font-semibold">تعذّر عرض الملف</p>
          <p className="mt-1 text-sm text-muted-foreground">{state.error}</p>
        </div>
      ) : !state.url ? (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-5 animate-spin motion-reduce:animate-none" />جارٍ تجهيز الملف…
        </p>
      ) : file.kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element -- رابط blob مؤقت لا يمر بمحسّن الصور
        <img src={state.url} alt={file.title} className="max-h-full max-w-full object-contain p-4" />
      ) : (
        <iframe src={state.url} title={file.title} className="size-full border-0 bg-white" />
      )}
    </div>
  );
}
