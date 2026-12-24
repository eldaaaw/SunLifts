// مستندات الإثبات المرفوعة (القائمة السوداء، مساندة الدفاع المدني): صور أو PDF فقط،
// ويُتحقق من التوقيع الفعلي في أول الملف، فلا يُقبل ملف يدّعي نوعاً غير نوعه
export const PROOF_MIMES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const MAGIC: Record<string, (b: Buffer) => boolean> = {
  "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  "image/webp": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
  "application/pdf": (b) => b.subarray(0, 5).toString("latin1") === "%PDF-",
};
export const isProofFile = (mime: string, data: Buffer) => PROOF_MIMES.includes(mime) && MAGIC[mime](data);
/** صورة معاينة: JPEG أو PNG أو WebP، ومحتواها يطابق النوع المُعلن (لا ملف بامتداد مزوَّر) */
export const PHOTO_FILE_MIMES = ["image/jpeg", "image/png", "image/webp"];
export const isPhotoFile = (mime: string, data: Buffer) => PHOTO_FILE_MIMES.includes(mime) && MAGIC[mime](data);
