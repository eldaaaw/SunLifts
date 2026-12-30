/**
 * CSV يفتحه Excel بالعربية: BOM لترميز UTF-8، وأسطر CRLF، وكل نص بين علامتي اقتباس.
 * النص الذي يبدأ بـ = + - @ يُسبق بفاصلة عليا فلا يُنفَّذ معادلة (اسم عميل مثل ‎=HYPERLINK(…)‎). الأرقام تُكتب أرقاماً.
 */
export type CsvCell = string | number | null | undefined;
const cell = (v: CsvCell) => {
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : v.toFixed(2);
  if (!v) return "";
  return `"${(/^[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]*[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
};
export const toCsv = (rows: CsvCell[][]) => `\ufeff${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
/** 0501234567 ← 050-123-4567: نص فيبقى الصفر الأول */
export const csvPhone = (p: string) => p.replace(/^(05\d)(\d{3})(\d{4})$/, "$1-$2-$3");
