import { HttpError } from "./errors";
import { cupsSocketMissing, runLp } from "./run-lp";

/**
 * الطباعة المباشرة على طابعة الستيكرات عبر CUPS في السيرفر (الأمر lp، في lib/run-lp.ts).
 * التطبيق في Docker يصل إلى CUPS المضيف عبر مقبسه (/run/cups/cups.sock مركّباً في الحاوية، CUPS_SERVER في docker-compose).
 * STICKER_PRINTER = اسم الطابعة في CUPS (افتراضياً elev-sticker، كما أُضيفت بـ lpadmin).
 */
export const stickerPrinter = () => process.env.STICKER_PRINTER?.trim() || "elev-sticker";

export async function printPdf(pdf: Buffer, title: string, opts: { printer?: string; media?: string } = {}): Promise<{ jobId: string; printer: string }> {
  const printer = opts.printer ?? stickerPrinter();
  // -t عنوان المهمة في قائمة الطابعة؛ media = مقاس الورق؛ الملف من stdin
  const safeTitle = title.replace(/[^\p{L}\p{N} _.-]/gu, " ").slice(0, 80);
  const r = await runLp(["-d", printer, "-t", safeTitle, "-o", `media=${opts.media ?? "A5"}`], pdf);

  if (r.timedOut) throw new HttpError(504, "لم تستجب خدمة الطباعة (CUPS) في السيرفر خلال 30 ثانية.");
  if (r.spawnError) {
    throw r.spawnError.code === "ENOENT"
      ? new HttpError(503, "أداة الطباعة (lp) غير مثبتة في التطبيق. حدّث السيرفر بـ ./update.sh ليُعاد بناء التطبيق.")
      : new HttpError(503, `تعذّر تشغيل الطباعة: ${r.spawnError.message}`);
  }
  if (r.code === 0) return { jobId: r.out.match(/request id is (\S+)/)?.[1] ?? "", printer };

  const msg = r.err.trim() || r.out.trim();
  // lp يقول «الطابعة غير موجودة» أيضاً حين لا يصل إلى CUPS أصلاً: نفرّق بوجود المقبس
  if (cupsSocketMissing())
    throw new HttpError(503, "خدمة الطباعة (CUPS) لا تعمل في السيرفر أو غير مثبتة. شغّلها: sudo systemctl restart cups");
  if (/does not exist|not exist/i.test(msg))
    throw new HttpError(503, `الطابعة «${printer}» غير معرّفة في السيرفر. أضفها بالأمر lpadmin (راجع DEPLOY-LOCAL.md).`);
  if (/connect|Connection refused|No such file|scheduler/i.test(msg))
    throw new HttpError(503, "تعذّر الاتصال بخدمة الطباعة (CUPS) في السيرفر. تأكد أنها تعمل: sudo systemctl status cups");
  if (/not accepting|disabled|stopped/i.test(msg))
    throw new HttpError(503, `الطابعة «${printer}» متوقفة في السيرفر. فعّلها: sudo cupsenable ${printer} && sudo cupsaccept ${printer}`);
  throw new HttpError(502, `رفضت خدمة الطباعة المهمة: ${msg || `رمز الخروج ${r.code}`}`);
}
