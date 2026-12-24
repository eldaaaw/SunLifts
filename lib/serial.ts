import type { PoolClient } from "pg";

export type DocType = "contract" | "quote";

const FALLBACK_QUOTE_PREFIX = "QUO";

/** عرض السعر: QUO + 2026 + 1  =>  QUO-2026-0001 */
export function formatSerial(prefix: string, year: number, seq: number, pad = 4): string {
  return `${prefix}-${year}-${String(seq).padStart(pad, "0")}`;
}

/**
 * العقد: سنتان ثم التسلسل بلا بادئة، 2026 + 11  =>  26-0011.
 * العدّاد نفسه لكل سنة، فالعقود المعتمدة سابقاً بصيغة ELEV-2026-0011 تبقى كما هي ويكمل الجديد بعدها بلا تكرار.
 */
export function contractSerial(year: number, seq: number): string {
  return `${String(year % 100).padStart(2, "0")}-${String(seq).padStart(4, "0")}`;
}

/** رقم العقد للعرض، مع رقمه القديم إن وُجد: 26-0011 (مرجع قديم: 20/48) */
export function contractNumberText(serial: string | null | undefined, legacy?: string | null): string {
  const s = serial || "مسودة";
  return legacy?.trim() ? `${s} (مرجع قديم: ${legacy.trim()})` : s;
}

/** المراجعة الأولى بنفس الرقم، والمراجعات اللاحقة تأخذ لاحقة -R2, -R3 ... */
export function revisionSerial(base: string, revision: number): string {
  return revision > 1 ? `${base}-R${revision}` : base;
}

/** السنة حسب توقيت الرياض (حتى لا يتغير الترقيم خطأً عند منتصف الليل UTC). */
export function currentYearRiyadh(date = new Date()): number {
  return Number(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric" }).format(date)
  );
}

/**
 * يحجز رقماً تسلسلياً جديداً. يجب استدعاؤها داخل نفس المعاملة التي تؤكد الوثيقة:
 *  - next_serial_value تقفل صف العدّاد حتى COMMIT => لا يمكن لطلبين الحصول على نفس الرقم.
 *  - عند فشل المعاملة (ROLLBACK) يتراجع العدّاد => لا فجوات.
 */
export async function allocateSerial(client: PoolClient, docType: DocType, date = new Date()) {
  const year = currentYearRiyadh(date);

  const { rows } = await client.query(`select next_serial_value($1::doc_type, $2) as seq`, [docType, year]);
  const seq: number = rows[0].seq;
  if (docType === "contract") return { base: contractSerial(year, seq), year, seq };

  const { rows: s } = await client.query(`select serial_prefixes from company_settings where id = 1`);
  const prefix: string = s[0]?.serial_prefixes?.quote ?? FALLBACK_QUOTE_PREFIX;
  return { base: formatSerial(prefix, year, seq), year, seq };
}
