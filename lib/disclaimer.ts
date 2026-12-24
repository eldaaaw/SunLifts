import { BUILDING_DISPLAY } from "./assets";
import { pool } from "./db";
import { HttpError } from "./errors";
import { loadSettings } from "./documents";
import { requireCompanyIdentity } from "./company";
import { slashDate, toDateStr } from "./dates";
import { ELEVATOR_ORDER } from "./assets";
import type { DisclaimerData } from "@/components/disclaimer-sheet";

/**
 * خطابات إخلاء المسؤولية عن رفض الصيانة (contract_disclaimers، ترحيل 039).
 * الإصدار يحفظ لقطة ثابتة لما صدر (العميل ورقم العقد والمباني والأرقام التسلسلية والأعطال والتاريخ)؛
 * والـ PDF يُولَّد عند الطلب من اللقطة (lib/pdf.ts renderDisclaimerPdf) فيطابق ما صدر دائماً.
 */
export const DEFECTS_MAX = 2000;
const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

export type DisclaimerRow = { id: string; serials: string[]; issueDate: string; defects: string };

/** يُصدر خطاباً لمصعد أو أكثر من مصاعد العقد ويحفظه في أرشيف العقد. يرمي HttpError برسالة واضحة لكل خطأ إدخال */
export async function createDisclaimer(rootId: string, elevatorIds: string[], defects: string, userId: string | null): Promise<string> {
  if (!isUuid(rootId)) throw new HttpError(404, "العقد غير موجود");
  const ids = [...new Set(elevatorIds.filter(isUuid))];
  if (ids.length === 0) throw new HttpError(400, "اختر مصعداً واحداً على الأقل");
  if (ids.length > 100) throw new HttpError(400, "المصاعد كثيرة جداً");
  const text = defects.trim();
  if (text.length < 3) throw new HttpError(400, "اكتب الأعطال التي وُجدت");
  if (text.length > DEFECTS_MAX) throw new HttpError(400, `وصف الأعطال ${DEFECTS_MAX} حرف كحد أقصى`);

  const d = (await pool.query(
    `select d.serial_number, c.name as client from documents d join clients c on c.id = d.client_id
      where d.root_id = $1 and d.doc_type = 'contract' order by (d.status = 'confirmed') desc, d.revision desc limit 1`, [rootId])).rows[0];
  if (!d) throw new HttpError(404, "العقد غير موجود");
  const { rows: els } = await pool.query(
    `select e.id, e.serial_number, ${BUILDING_DISPLAY} as building from contract_elevators_link l join elevators e on e.id = l.elevator_id join buildings b on b.id = e.building_id
      where l.contract_root_id = $1 and e.id = any($2::uuid[]) order by ${ELEVATOR_ORDER}`, [rootId, ids]);
  if (els.length !== ids.length) throw new HttpError(400, "أحد المصاعد المختارة غير مشمول بهذا العقد");

  const buildings = [...new Set(els.map((e) => e.building as string))];
  return (await pool.query(
    `insert into contract_disclaimers (contract_root_id, elevator_ids, elevator_serials, building_names, client_name, contract_number, defects, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [rootId, els.map((e) => e.id), els.map((e) => e.serial_number), buildings, d.client, d.serial_number ?? "", text, userId])).rows[0].id;
}

/** بيانات الخطاب للطباعة (من اللقطة المحفوظة). full = بالورق الرسمي */
export async function disclaimerData(id: string, full = true): Promise<DisclaimerData & { rootId: string }> {
  if (!isUuid(id)) throw new HttpError(404, "الخطاب غير موجود");
  const r = (await pool.query(`select * from contract_disclaimers where id = $1`, [id])).rows[0];
  if (!r) throw new HttpError(404, "الخطاب غير موجود");
  // الخطاب يُخلي مسؤولية المنشأة باسمها في نسختيه: لا إصدار قبل اكتمال هويتها (409)
  const company = await requireCompanyIdentity();
  const settings = full ? await loadSettings() : null;
  return {
    rootId: r.contract_root_id, date: slashDate(toDateStr(r.issue_date)), clientName: r.client_name, buildingName: (r.building_names as string[]).join("، "),
    contractNumber: r.contract_number, elevatorSerials: r.elevator_serials, defects: r.defects, letterheadUrl: settings?.letterheadUrl ?? null,
    companyName: company.companyName,
  };
}

/** خطابات العقد، الأحدث أولاً (لقائمة ملفات العقد) */
export async function listDisclaimers(rootId: string): Promise<DisclaimerRow[]> {
  if (!isUuid(rootId)) return [];
  const { rows } = await pool.query(
    `select id, elevator_serials, issue_date, defects from contract_disclaimers where contract_root_id = $1 order by created_at desc`, [rootId]);
  return rows.map((r) => ({ id: r.id, serials: r.elevator_serials, issueDate: toDateStr(r.issue_date), defects: r.defects }));
}
