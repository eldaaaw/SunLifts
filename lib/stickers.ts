import { pool } from "./db";
import { HttpError } from "./errors";
import { companyBrand } from "./company";
import { BUILDING_DISPLAY, ELEVATOR_ORDER } from "./assets";

/**
 * ستيكرات المصاعد (A5، ستيكر لكل مصعد): بيانات العقد ومصاعده المرتبطة بترتيبها الثابت.
 * index/total = موضع المصعد بين كل مصاعد العقد (لا بين المختارة للطباعة فقط)، فيبقى «2 / 4» صحيحاً عند إعادة طباعة مصعد واحد.
 */
export type Sticker = { id: string; serial: string; name: string; type: string; building: string; index: number; total: number };
export type StickerSheetData = {
  docId: string; contractNumber: string; title: string; client: string;
  /** الحمولة مقسومة من نص العقد «630 كجم - 8 أشخاص» */
  capacity: { main: string; persons: string };
  phone: string;
  stickers: Sticker[];
  /** شعار المنشأة واسمها من «بيانات المنشأة» (بلا شعار يُطبع الاسم) */
  brand: { name: string; logoUrl: string | null };
};

/** رقم الطوارئ المطبوع على الستيكر: STICKER_PHONE من إعدادات الخادم إن وُجد، وإلا هاتف المنشأة من «بيانات المنشأة» */
export const stickerPhone = (companyPhone: string) => process.env.STICKER_PHONE?.trim() || companyPhone.trim();

/** «630 كجم - 8 أشخاص» ← { main: "630 كجم", persons: "8 أشخاص" }؛ نص بلا فاصل يبقى كله في main */
export function splitCapacity(text: string | null | undefined): { main: string; persons: string } {
  const s = (text ?? "").replace(/\s+/g, " ").trim();
  const parts = s.split(/\s+[-–—]\s+|\s*[|،]\s*/).map((x) => x.trim()).filter(Boolean);
  if (parts.length >= 2) return { main: parts[0], persons: parts.slice(1).join(" - ") };
  return { main: s, persons: "" };
}

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

/** يحلّل قائمة المعرّفات من الرابط (?ids=a,b) */
export const parseIds = (raw: string | null | undefined) =>
  [...new Set((raw ?? "").split(",").map((x) => x.trim()).filter(isUuid))].slice(0, 200);

/** ids فارغة = كل مصاعد العقد */
export async function contractStickers(rootId: string, ids: string[] = []): Promise<StickerSheetData> {
  if (!isUuid(rootId)) throw new HttpError(404, "العقد غير موجود");
  const d = (await pool.query(
    `select d.id, d.serial_number, d.title, d.meta, c.name as client
       from documents d join clients c on c.id = d.client_id
      where d.root_id = $1 and d.doc_type = 'contract'
      order by (d.status = 'confirmed') desc, d.revision desc limit 1`, [rootId])).rows[0];
  if (!d) throw new HttpError(404, "العقد غير موجود");
  const { rows } = await pool.query(
    `select e.id, e.serial_number, e.name_or_number, e.type, ${BUILDING_DISPLAY} as building
       from contract_elevators_link l join elevators e on e.id = l.elevator_id join buildings b on b.id = e.building_id
      where l.contract_root_id = $1 order by ${ELEVATOR_ORDER}`, [rootId]);
  if (!rows.length) throw new HttpError(409, "لا توجد مصاعد مرتبطة بهذا العقد بعد. اعتمد العقد أو اربط مصاعده أولاً.");
  const contractType = String(d.meta?.elevatorType ?? "").trim();
  const all: Sticker[] = rows.map((r, i) => ({
    id: r.id, serial: r.serial_number, name: r.name_or_number, type: (r.type || contractType).trim(),
    building: r.building, index: i + 1, total: rows.length,
  }));
  const wanted = new Set(ids);
  const stickers = ids.length ? all.filter((s) => wanted.has(s.id)) : all;
  if (!stickers.length) throw new HttpError(400, "اختر مصعداً واحداً على الأقل من مصاعد هذا العقد");
  const brand = await companyBrand();
  return {
    docId: d.id, contractNumber: d.serial_number ?? "", title: d.title ?? "", client: d.client ?? "",
    capacity: splitCapacity(d.meta?.capacity), phone: stickerPhone(brand.phone), stickers,
    brand: { name: brand.name, logoUrl: brand.logoUrl },
  };
}

/** عنوان الموقع لرابط رمز QR: PUBLIC_BASE_URL إن ضُبط، وإلا عنوان الطلب نفسه */
export function publicBaseUrl(req: Request) {
  const env = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
  if (env) return env;
  const h = req.headers, host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  return `${h.get("x-forwarded-proto") ?? (/^(localhost|127\.|\d+\.\d+\.\d+\.\d+)/.test(host) ? "http" : "https")}://${host}`;
}

/**
 * رابط رمز QR: /e/<المصعد> يحوّل إلى العقد الحالي للمصعد وتُفتح فيه نافذته.
 * لا يحمل رقم نسخة العقد، فيبقى الستيكر صالحاً بعد مراجعة العقد أو تجديده.
 */
export const stickerUrl = (base: string, elevatorId: string) => `${base}/e/${elevatorId}`;
