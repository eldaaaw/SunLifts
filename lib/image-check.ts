// فحص الصور المرفوعة بلا مكتبة خارجية: النوع من توقيع أول الملف (لا من الاسم ولا من نوع المتصفح)،
// والأبعاد من ترويسة الملف دون فكّ الصورة، فتُرفض «قنبلة الضغط» (ملف صغير بأبعاد هائلة) قبل أن تصل إلى Chrome.
// SVG غير مقبول أبداً: نص قابل للتنفيذ (سكربتات وروابط خارجية) داخل مولّد PDF.

export type ImageMime = "image/jpeg" | "image/png" | "image/webp";
export type ImageInfo = { mime: ImageMime; width: number; height: number };

const u16be = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32be = (b: Uint8Array, i: number) => ((b[i] << 24) >>> 0) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
const u24le = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const ascii = (b: Uint8Array, i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));

/** النوع الفعلي من التوقيع، أو null */
export function sniffImage(b: Uint8Array): ImageMime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return "image/png";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "image/webp";
  return null;
}

function pngSize(b: Uint8Array) {
  // التوقيع (8) ثم أول مقطع IHDR: الطول (4) والنوع (4) ثم العرض والارتفاع
  if (b.length < 24 || ascii(b, 12, 4) !== "IHDR") return null;
  return { width: u32be(b, 16), height: u32be(b, 20) };
}
function jpegSize(b: Uint8Array) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }                       // حشو
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = u16be(b, i + 2);
    if (len < 2) return null;
    // SOF0..SOF15 ما عدا DHT (C4) وJPG (C8) وDAC (CC)
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: u16be(b, i + 5), width: u16be(b, i + 7) };
    if (m === 0xd9 || m === 0xda) return null;               // نهاية الصورة أو بداية البيانات قبل ترويسة الأبعاد
    i += 2 + len;
  }
  return null;
}
function webpSize(b: Uint8Array) {
  if (b.length < 16) return null;
  const chunk = ascii(b, 12, 4);
  // أطوال الترويسة لكل نوع: VP8X وVP8 تحتاجان 30 بايتاً، وVP8L (بلا فقد) 25 بايتاً
  if (chunk === "VP8X" && b.length >= 30) return { width: 1 + u24le(b, 24), height: 1 + u24le(b, 27) };
  if (chunk === "VP8 " && b.length >= 30) {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
  }
  if (chunk === "VP8L" && b.length >= 25) {
    if (b[20] !== 0x2f) return null;
    return { width: 1 + (b[21] | ((b[22] & 0x3f) << 8)), height: 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 0x0f) << 10)) };
  }
  return null;
}

/** النوع والأبعاد، أو null إن لم تكن صورة JPEG/PNG/WebP سليمة الترويسة */
export function imageInfo(b: Uint8Array): ImageInfo | null {
  const mime = sniffImage(b);
  if (!mime) return null;
  const size = mime === "image/png" ? pngSize(b) : mime === "image/jpeg" ? jpegSize(b) : webpSize(b);
  if (!size || size.width < 1 || size.height < 1) return null;
  return { mime, ...size };
}
