// أسماء الملفات المُحمَّلة: عربية مقروءة («العميل - المبنى - الرقم.pdf») مع بديل لاتيني للمتصفحات القديمة.
// بلا اعتماد على الخادم: يُستخدم في المسارات (الترويسة) وفي المتصفح (قراءة الاسم من الترويسة).

/** يحذف ما لا يصلح في أسماء الملفات (/ \ : * ? " < > | ومحارف التحكم) ويضغط المسافات */
export const safeFilePart = (s: string | null | undefined) =>
  String(s ?? "").replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();

/** «اسم العميل - اسم المبنى - C-2026-0006 (إضافة).pdf»: الأجزاء الفارغة تُتجاهل، والطول محدود */
export function documentFileName(parts: (string | null | undefined)[], extra = "", ext = "pdf"): string {
  const base = parts.map(safeFilePart).filter(Boolean).join(" - ").slice(0, 150).trim();
  const tail = safeFilePart(extra);
  return `${base || "document"}${tail ? ` (${tail})` : ""}.${ext}`;
}

/** ترويسة Content-Disposition: الاسم العربي (filename*) وبديل لاتيني (filename) */
export function contentDisposition(type: "inline" | "attachment", name: string, asciiFallback: string): string {
  const ascii = asciiFallback.replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "") || "file";
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** اسم الملف من ترويسة Content-Disposition (العربي أولاً) */
export function fileNameFromHeader(header: string | null, fallback: string): string {
  const h = header ?? "";
  const star = /filename\*=UTF-8''([^;]+)/i.exec(h)?.[1];
  if (star) { try { return decodeURIComponent(star); } catch { /* اسم تالف: البديل */ } }
  return /filename="([^"]+)"/.exec(h)?.[1] ?? fallback;
}
