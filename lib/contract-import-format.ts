// صيغة ملف استيراد العقود القديمة (CSV): الأعمدة، وقراءة الملف، والتحقق من كل سطر. بلا اعتماد على الخادم:
// النافذة تبني منها نموذج CSV، ومسار الـ API يتحقق بها.
import { normalizeAr } from "./arabic-search";
import { VAT_RATE } from "./vat";

export const IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const IMPORT_MAX_ROWS = 2000;

export type ImportField = "client" | "agent" | "serial" | "value" | "start" | "end" | "elevators" | "percent" | "payment" | "state" | "location"
  | "elevatorType" | "floors" | "capacity" | "doorType" | "doorSize";
/**
 * المسدَّد من العقد المستورد (يصير «المسدَّد خارج النظام»، ترحيل 058): لا شيء (فارغ أو «لم يتم السداد») = 0،
 * «تم السداد» = كامل المستحق شامل الضريبة، رقم = المبلغ المسدَّد شاملاً الضريبة، ونسبة (50%) = تلك النسبة من المستحق.
 */
export type PaidSpec = { kind: "none" } | { kind: "full" } | { kind: "amount"; value: number } | { kind: "percent"; value: number };
export type StateKey = "active" | "pending" | "cancelled";

/** الأعمدة بترتيب النموذج. الأسماء البديلة (عربية وإنجليزية) تُقبل في رأس الملف بأي ترتيب */
export const IMPORT_COLUMNS: { field: ImportField; header: string; aliases: string[]; required: boolean; example: string }[] = [
  { field: "client", header: "اسم العميل", aliases: ["العميل", "Client Name", "Client"], required: true, example: "مؤسسة النور التجارية" },
  { field: "agent", header: "اسم المندوب", aliases: ["المندوب", "Rep/Agent Name", "Agent Name", "Rep Name", "Agent", "Rep"], required: false, example: "أحمد علي" },
  { field: "serial", header: "رقم العقد", aliases: ["Contract Number", "Contract No", "Serial"], required: true, example: "24-0015" },
  { field: "value", header: "القيمة", aliases: ["قيمة العقد", "Value", "Amount"], required: true, example: "12000" },
  { field: "start", header: "تاريخ البداية", aliases: ["البداية", "Start Date", "Start"], required: true, example: "2024-01-15" },
  { field: "end", header: "تاريخ النهاية", aliases: ["النهاية", "End Date", "End"], required: true, example: "2025-01-14" },
  { field: "elevators", header: "عدد المصاعد", aliases: ["Elevators", "Elevators Count"], required: false, example: "1" },
  { field: "percent", header: "نسبة العمولة", aliases: ["العمولة", "Commission", "Commission %"], required: false, example: "0" },
  { field: "payment", header: "المسدَّد", aliases: ["حالة السداد", "السداد", "المبلغ المسدد", "Payment", "Payment Status", "Paid", "Paid Amount"], required: false, example: "تم السداد" },
  { field: "state", header: "حالة العقد", aliases: ["State", "Status", "Contract Status"], required: false, example: "فعال" },
  { field: "location", header: "الموقع", aliases: ["Location", "Site"], required: false, example: "حي النسيم، مكة المكرمة" },
  // بيانات المصعد: تُحفظ في حقول العقد نفسها (meta) كما يملؤها منشئ العقود
  { field: "elevatorType", header: "نوع المصعد", aliases: ["Elevator Type"], required: false, example: "ركاب" },
  { field: "floors", header: "عدد الأدوار", aliases: ["الأدوار", "Floors", "Number of Floors"], required: false, example: "5" },
  { field: "capacity", header: "الحمولة", aliases: ["Capacity", "Load"], required: false, example: "630 كجم" },
  { field: "doorType", header: "نوع الباب", aliases: ["Door Type"], required: false, example: "أوتوماتيك سنتر" },
  { field: "doorSize", header: "مقاس الباب", aliases: ["حجم الباب", "Door Size"], required: false, example: "80 سم" },
];

/** قيم الأعمدة الاختيارية حين تُترك فارغة (تظهر في النافذة) */
/** الفارغ في «المسدَّد» = لم يُسدَّد شيء (لا يُفترض السداد بصمت) */
export const IMPORT_DEFAULTS = { elevators: 1, percent: 0, payment: { kind: "none" } as PaidSpec, state: "active" as StateKey };

const PAYMENT_WORDS: Record<"paid" | "unpaid" | "installments", string[]> = {
  paid: ["تم السداد", "مسدد", "مدفوع", "تم الدفع", "paid"],
  unpaid: ["لم يتم السداد", "غير مسدد", "غير مدفوع", "لم يتم الدفع", "unpaid"],
  installments: ["سيتم سداد دفعات", "دفعات", "اقساط", "installments"],      // لا يحدد المبلغ: يُطلب المبلغ أو النسبة
};
const STATE_WORDS: Record<StateKey, string[]> = {
  active: ["فعال", "ساري", "active"],
  pending: ["انتظار", "معلق", "pending"],
  cancelled: ["ملغي", "ملغى", "cancelled", "canceled"],
};

/** مفتاح المطابقة للأسماء: يوحّد الهمزات والتاء المربوطة والألف المقصورة ويحذف التشكيل والمسافات الزائدة */
export const nameKey = (s: string) => normalizeAr(s);
/** الاسم كما يُحفظ (إن لم يكن موجوداً): كما كُتب بلا مسافات زائدة */
export const cleanName = (s: string) => (s ?? "").replace(/[‎‏‪-‮]/g, "").replace(/\s+/g, " ").trim();

const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));

/** قارئ CSV (RFC 4180): علامات اقتباس، وأسطر داخل الخانة، وفاصل , أو ; أو Tab (يُكتشف من سطر الرأس)، وBOM.
 *  line = رقم السطر في الملف الذي يبدأ عنده الصف (تُحذف الصفوف الفارغة ويبقى ترقيم ما بعدها صحيحاً) */
export function parseCsv(text: string): { cells: string[]; line: number }[] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const sep = [",", ";", "\t"].reduce((a, b) => (count(b) > count(a) ? b : a), ",");
  const rows: { cells: string[]; line: number }[] = [];
  let row: string[] = [], cell = "", quoted = false, line = 1, rowLine = 1;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else { if (ch === "\n") line++; cell += ch; }
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push({ cells: row, line: rowLine }); row = []; cell = "";
      rowLine = ++line;
    } else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push({ cells: row, line: rowLine }); }
  return rows.filter((r) => r.cells.some((c) => c.trim() !== ""));
}

export type ImportRow = {
  line: number; client: string; agent: string; serial: string; value: number;
  start: string; end: string; elevators: number; percent: number; payment: PaidSpec; state: StateKey; location: string;
  /** بيانات المصعد: نصوص (فارغ = غير مذكور)، وعدد الأدوار عدد صحيح أو null */
  elevatorType: string; floors: number | null; capacity: string; doorType: string; doorSize: string;
};
export type RowError = { line: number; message: string };

/** 2024-01-15 أو 2024/1/15 أو 15/01/2024 (اليوم أولاً) => 2024-01-15، أو null */
export function parseDate(raw: string): string | null {
  const s = digits(raw.trim());
  let y: number, m: number, d: number;
  let r = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (r) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s))) [d, m, y] = [+r[1], +r[2], +r[3]];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (y < 1990 || y > 2100 || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function parseNumber(raw: string): number | null {
  const s = digits(raw).replace(/[٬,\s]/g, "").replace(/٫/g, ".").replace(/(ر\.?س\.?|ريال|sar|⃁)/gi, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

const pick = <K extends string>(raw: string, words: Record<K, string[]>): K | null => {
  const k = normalizeAr(raw);
  return (Object.keys(words) as K[]).find((key) => words[key].some((w) => normalizeAr(w) === k)) ?? null;
};

/** يقرأ الملف كاملاً: سطر الرأس يحدد الأعمدة، ثم كل سطر يُتحقق منه. line = رقم السطر في الملف (الرأس = 1) */
export function readImportFile(text: string): { rows: ImportRow[]; errors: RowError[]; missing: string[] } {
  const table = parseCsv(text);
  if (table.length === 0) return { rows: [], errors: [{ line: 1, message: "الملف فارغ" }], missing: [] };
  const head = table[0].cells.map((h) => normalizeAr(h));
  const index = {} as Record<ImportField, number>;
  for (const c of IMPORT_COLUMNS) index[c.field] = head.findIndex((h) => [c.header, ...c.aliases].some((a) => normalizeAr(a) === h));
  const missing = IMPORT_COLUMNS.filter((c) => c.required && index[c.field] < 0).map((c) => c.header);
  if (missing.length) return { rows: [], errors: [], missing };
  if (table.length - 1 > IMPORT_MAX_ROWS) return { rows: [], errors: [{ line: 1, message: `الملف أكبر من الحد (${IMPORT_MAX_ROWS} عقد في المرة). قسّمه إلى ملفات أصغر.` }], missing: [] };

  const rows: ImportRow[] = [], errors: RowError[] = [];
  const seen = new Map<string, number>();
  table.slice(1).forEach(({ cells, line }) => {
    const get = (f: ImportField) => (index[f] >= 0 ? (cells[index[f]] ?? "").trim() : "");
    const bad = (message: string) => errors.push({ line, message });
    const n0 = errors.length;

    const client = cleanName(get("client"));
    if (!client) bad("اسم العميل مطلوب");
    else if (client.length > 200) bad("اسم العميل طويل جداً");
    const agent = cleanName(get("agent"));
    if (agent.length > 120) bad("اسم المندوب طويل جداً");
    const serial = digits(get("serial")).replace(/\s+/g, " ").trim();
    if (!serial) bad("رقم العقد مطلوب");
    else if (serial.length > 60) bad("رقم العقد طويل جداً");
    else if (seen.has(serial.toLowerCase())) bad(`رقم العقد مكرر في الملف (السطر ${seen.get(serial.toLowerCase())})`);
    else seen.set(serial.toLowerCase(), line);

    const value = parseNumber(get("value"));
    if (value === null) bad("القيمة يجب أن تكون رقماً (مثل 12000 أو 12,000.50)");
    else if (value > 1e9) bad("القيمة كبيرة جداً");
    const start = parseDate(get("start")), end = parseDate(get("end"));
    if (!start) bad("تاريخ البداية غير صالح (اكتبه 2024-01-15 أو 15/01/2024)");
    if (!end) bad("تاريخ النهاية غير صالح (اكتبه 2025-01-14 أو 14/01/2025)");
    if (start && end && end < start) bad("تاريخ النهاية قبل تاريخ البداية");

    const elevRaw = get("elevators"), pctRaw = get("percent"), payRaw = get("payment"), stateRaw = get("state");
    const elevators = elevRaw ? parseNumber(elevRaw) : IMPORT_DEFAULTS.elevators;
    if (elevators === null || !Number.isInteger(elevators) || elevators < 1 || elevators > 1000) bad("عدد المصاعد يجب أن يكون عدداً صحيحاً من 1 إلى 1000");
    const percent = pctRaw ? parseNumber(pctRaw.replace("%", "")) : IMPORT_DEFAULTS.percent;
    if (percent === null || percent > 100) bad("نسبة العمولة يجب أن تكون من 0 إلى 100");
    if (percent && !agent) bad("نسبة العمولة بلا مندوب: اكتب اسم المندوب أو اترك النسبة فارغة");
    let payment: PaidSpec | null = IMPORT_DEFAULTS.payment;
    if (payRaw) {
      const word = pick(payRaw, PAYMENT_WORDS), pctMatch = /^\s*([\d٠-٩.٫]+)\s*[%٪]\s*$/.exec(payRaw);
      if (word === "paid") payment = { kind: "full" };
      else if (word === "unpaid") payment = { kind: "none" };
      else if (word === "installments") { payment = null; bad("اكتب المبلغ المسدَّد (مثل 5000) أو نسبته (مثل 50%) بدل «دفعات»"); }
      else if (pctMatch) {
        const p = parseNumber(pctMatch[1]);
        if (p === null || p > 100) { payment = null; bad("نسبة المسدَّد من 0% إلى 100%"); } else payment = { kind: "percent", value: p };
      } else {
        const a = parseNumber(payRaw);
        if (a === null) { payment = null; bad("المسدَّد غير معروف: تم السداد، لم يتم السداد، مبلغ (مثل 5000) أو نسبة (مثل 50%)"); }
        else if (value !== null && a > Math.round(value * (100 + VAT_RATE)) / 100 + 0.01) { payment = null; bad("المبلغ المسدَّد أكبر من قيمة العقد شاملة الضريبة"); }
        else payment = { kind: "amount", value: a };
      }
    }
    const state = stateRaw ? pick(stateRaw, STATE_WORDS) : IMPORT_DEFAULTS.state;
    if (!state) bad("حالة العقد غير معروفة (فعال، انتظار، ملغي)");
    const location = get("location").replace(/\s+/g, " ");
    if (location.length > 300) bad("الموقع طويل جداً");
    const spec = (f: ImportField, label: string) => { const v = get(f).replace(/\s+/g, " "); if (v.length > 100) bad(`${label} طويل جداً`); return v; };
    const elevatorType = spec("elevatorType", "نوع المصعد"), capacity = spec("capacity", "الحمولة");
    const doorType = spec("doorType", "نوع الباب"), doorSize = spec("doorSize", "مقاس الباب");
    const floorsRaw = get("floors");
    const floors = floorsRaw ? parseNumber(floorsRaw) : null;
    if (floorsRaw && (floors === null || !Number.isInteger(floors) || floors > 300)) bad("عدد الأدوار يجب أن يكون عدداً صحيحاً (مثل 5)");

    if (errors.length === n0) rows.push({ line, client, agent, serial, value: value!, start: start!, end: end!, elevators: elevators!, percent: percent!, payment: payment!, state: state!, location,
      elevatorType, floors, capacity, doorType, doorSize });
  });
  return { rows, errors, missing: [] };
}

/** نموذج CSV: رأس الأعمدة وسطر مثال. BOM كي يقرأ Excel العربية بترميز UTF-8 */
export function importTemplateCsv(): string {
  const q = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return "﻿" + [IMPORT_COLUMNS.map((c) => q(c.header)).join(","), IMPORT_COLUMNS.map((c) => q(c.example)).join(",")].join("\r\n") + "\r\n";
}
