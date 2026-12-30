import type { PoolClient } from "pg";
import { db, withTx, type Queryable } from "./db";
import { HttpError } from "./errors";
import { normalizeAr } from "./arabic-search";

/**
 * هرمية الأصول (ترحيل 030): العميل ← المباني ← المصاعد، والعقد يرتبط بمصاعد محددة (contract_elevators_link).
 * عقد المبنى المعروض في ملف العميل مشتق من مصاعده. الحذف يُرفض برسالة واضحة ما دام على المبنى/المصعد ما يشير إليه.
 */
export type AssetContract = { rootId: string; docId: string; serial: string | null; active: boolean };
/** serial: الرقم التسلسلي من قاعدة البيانات (E-1500…، ترحيل 038)؛ لا يُمرَّر عند الإنشاء أبداً */
/** needsDetails = أُنشئ تلقائياً بديلاً (ترحيل 059) وتنقصه بياناته؛ plateSerial = رقم لوحة الصانع */
export type Elevator = { id: string; buildingId: string; serial: string; name: string; type: string; floors: number | null; contracts: AssetContract[]; tickets: number; needsDetails: boolean; plateSerial: string };
/**
 * المبنى = اسمه (label، مثل «شقق فواز الذهبي 2») + موقعه (name، مثل «العزيزية»)، ويُعرض «شقق فواز الذهبي 2 - العزيزية».
 * activeContract: أحدث عقد معتمد فعّال يشمل أحد مصاعد المبنى (null = بدون عقد فعّال).
 * conflicts: أسماء مبانٍ مختلفة في العقود المربوطة بمصاعده (بقايا الربط بالموقع وحده) => تنبيه ليُفصل يدوياً.
 */
export type Building = { id: string; name: string; label: string; address: string; elevators: Elevator[]; activeContract: AssetContract | null; conflicts: string[] };
/** مصعد للاختيار (العقد والبلاغ): مع اسم مبناه */
export type ElevatorOption = { id: string; label: string; buildingName: string };
/** مبنى بمصاعده كما تُعرض في «مباني ومصاعد العقد» وتُختار في «ربط مصاعد» */
export type BuildingElevators = { id: string; name: string; address: string; elevators: { id: string; serial: string; name: string; type: string; floors: number | null; needsDetails: boolean; plateSerial: string }[] };

const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);
const text = (x: unknown, max: number, label: string, required = false) => {
  const s = typeof x === "string" ? x.replace(/\s+/g, " ").trim() : "";
  if (required && !s) throw new HttpError(400, `${label} مطلوب`);
  if (s.length > max) throw new HttpError(400, `${label} طويل جداً`);
  return s;
};
const floorsOf = (x: unknown) => {
  if (x == null || x === "") return null;
  const n = Number(x);
  if (!Number.isInteger(n) || n < 1 || n > 300) throw new HttpError(400, "عدد الأدوار من 1 إلى 300");
  return n;
};
export const elevatorLabel = (building: string, elevator: string) => `${building} — ${elevator}`;
/** اسم المبنى للعرض في الاستعلامات (b = buildings): «الاسم - الموقع»، أو الموقع وحده */
export const BUILDING_DISPLAY = `(case when btrim(b.label) <> '' then b.label || ' - ' || b.name else b.name end)`;
/** مطابقة الأسماء: بلا فروق الهمزات والتشكيل والمسافات */
const collator = new Intl.Collator("ar", { numeric: true });
const same = (a: string, b: string) => normalizeAr(a.replace(/\s+/g, " ").trim()) === normalizeAr(b.replace(/\s+/g, " ").trim());
/**
 * ترتيب مصاعد العقد الثابت (e = elevators): بالرقم التسلسلي عددياً، وهو يُمنح بترتيب الإنشاء فيأتي «مصعد 1» أولاً.
 * رقم المصعد في قوائم فحص الزيارات (1…N) = موضعه بهذا الترتيب — في نافذة الزيارة ونافذة المصعد معاً.
 */
export const ELEVATOR_ORDER = `nullif(regexp_replace(e.serial_number, '\\D', '', 'g'), '')::numeric nulls last, e.created_at, e.id`;

// العقد الحالي لكل سلسلة (المعتمد أولاً) وهل هو فعّال
const CONTRACT = `left join lateral (select id, serial_number, status, confirmed_at, internal_name from documents where root_id = l.contract_root_id order by (status = 'confirmed') desc, revision desc limit 1) d on true
  left join contract_tracking ct on ct.root_id = l.contract_root_id`;
const ACTIVE = `(d.status = 'confirmed' and coalesce(ct.state, 'active') = 'active')`;

export async function clientAssets(clientId: string): Promise<Building[]> {
  if (!isUuid(clientId)) return [];
  const [b, e, links] = await Promise.all([
    db.query(`select id, name, label, address from buildings where client_id = $1 order by name, label, created_at`, [clientId]),
    db.query(
      `select e.id, e.building_id, e.serial_number, e.name_or_number, e.type, e.floors, e.needs_details, e.plate_serial, (select count(*)::int from tickets t where t.elevator_id = e.id) as tickets
         from elevators e join buildings b on b.id = e.building_id where b.client_id = $1 order by e.name_or_number, e.created_at`, [clientId]),
    db.query(
      `select l.elevator_id, e.building_id, l.contract_root_id, d.id as doc_id, d.serial_number, d.confirmed_at, nullif(btrim(d.internal_name), '') as internal_name, ${ACTIVE} as active,
              (select r.renewal_of_contract_id is not null from documents r where r.id = l.contract_root_id) as renews
         from contract_elevators_link l join elevators e on e.id = l.elevator_id join buildings b on b.id = e.building_id ${CONTRACT}
        where b.client_id = $1`, [clientId]),
  ]);
  const byElevator = new Map<string, AssetContract[]>();
  const activeByBuilding = new Map<string, { c: AssetContract; at: number }>();
  // أسماء المباني في العقود المربوطة بكل مبنى (لتنبيه الدمج القديم)
  const namesByBuilding = new Map<string, string[]>();
  for (const r of links.rows) {
    const c: AssetContract = { rootId: r.contract_root_id, docId: r.doc_id, serial: r.serial_number, active: r.active };
    (byElevator.get(r.elevator_id) ?? byElevator.set(r.elevator_id, []).get(r.elevator_id)!).push(c);
    // عقد المبنى: أحدث عقد معتمد فعّال يشمل أحد مصاعده
    const at = r.confirmed_at ? new Date(r.confirmed_at).getTime() : 0;
    if (r.active && (activeByBuilding.get(r.building_id)?.at ?? -1) < at) activeByBuilding.set(r.building_id, { c, at });
    // التجديد يرث مصاعد أصله ولو تغيّر اسمه، فلا يُعدّ مبنى آخر
    if (r.internal_name && !r.renews) {
      const list = namesByBuilding.get(r.building_id) ?? namesByBuilding.set(r.building_id, []).get(r.building_id)!;
      if (!list.some((x) => same(x, r.internal_name))) list.push(r.internal_name.replace(/\s+/g, " ").trim());
    }
  }
  // بالموقع ثم اسم المبنى، بلا فروق الهمزات/الياء وبالأرقام كأرقام («فواز 2» قبل «فواز 10»)
  const key = (r: { name: string; label: string }) => `${normalizeAr(r.name)}\u0001${normalizeAr(r.label)}`;
  const rows = [...b.rows].sort((x, y) => collator.compare(key(x), key(y)));
  return rows.map((r) => ({
    id: r.id, name: r.name, label: r.label, address: r.address, activeContract: activeByBuilding.get(r.id)?.c ?? null,
    conflicts: (namesByBuilding.get(r.id)?.length ?? 0) > 1 ? namesByBuilding.get(r.id)! : [],
    elevators: e.rows.filter((x) => x.building_id === r.id).map((x) => ({
      id: x.id, buildingId: x.building_id, serial: x.serial_number, name: x.name_or_number, type: x.type, floors: x.floors, tickets: x.tickets, contracts: byElevator.get(x.id) ?? [],
      needsDetails: x.needs_details, plateSerial: x.plate_serial,
    })),
  }));
}

/* ---------------- المباني ---------------- */
/** name = الموقع (الحي)، label = اسم المبنى (اختياري)؛ يكفي أحدهما */
function buildingFields(i: { name?: unknown; label?: unknown; address?: unknown }) {
  const label = text(i.label, 200, "اسم المبنى"), name = text(i.name, 200, "الموقع");
  if (!label && !name) throw new HttpError(400, "اكتب اسم المبنى أو موقعه");
  return { name: name || label, label: name ? label : "", address: text(i.address, 500, "العنوان") };
}
export async function createBuilding(clientId: string, i: { name?: unknown; label?: unknown; address?: unknown }): Promise<string> {
  if (!isUuid(clientId) || !(await db.query(`select 1 from clients where id = $1`, [clientId])).rows[0]) throw new HttpError(404, "العميل غير موجود");
  const f = buildingFields(i);
  return (await db.query(`insert into buildings (client_id, name, label, address) values ($1,$2,$3,$4) returning id`,
    [clientId, f.name, f.label, f.address])).rows[0].id;
}
export async function updateBuilding(id: string, i: { name?: unknown; label?: unknown; address?: unknown }): Promise<void> {
  if (!isUuid(id)) throw new HttpError(404, "المبنى غير موجود");
  const f = buildingFields(i);
  const r = await db.query(`update buildings set name = $2, label = $3, address = $4 where id = $1`, [id, f.name, f.label, f.address]);
  if (!r.rowCount) throw new HttpError(404, "المبنى غير موجود (ربما حُذف)");
}
export async function deleteBuilding(id: string): Promise<string> {
  if (!isUuid(id)) throw new HttpError(404, "المبنى غير موجود");
  const n = Number((await db.query(`select count(*) n from elevators where building_id = $1`, [id])).rows[0].n);
  if (n > 0) throw new HttpError(409, "في المبنى مصاعد مسجلة. احذفها أولاً.");
  if ((await db.query(`select 1 from pm_schedules where building_id = $1 limit 1`, [id])).rowCount) throw new HttpError(409, "على المبنى جدول صيانة وقائية. احذفه أو أبقِ المبنى حفاظاً على سجله.");
  const r = (await db.query(`delete from buildings b where id = $1 returning ${BUILDING_DISPLAY} as name`, [id])).rows[0];
  if (!r) throw new HttpError(404, "المبنى غير موجود (ربما حُذف)");
  return r.name;
}

/* ---------------- المصاعد ---------------- */
export async function createElevator(buildingId: string, i: { name?: unknown; type?: unknown; floors?: unknown }): Promise<string> {
  if (!isUuid(buildingId) || !(await db.query(`select 1 from buildings where id = $1`, [buildingId])).rows[0]) throw new HttpError(404, "المبنى غير موجود");
  // serial_number من القيمة الافتراضية (التسلسل) — لا يُمرَّر
  return (await db.query(`insert into elevators (building_id, name_or_number, type, floors) values ($1,$2,$3,$4) returning id`,
    [buildingId, text(i.name, 100, "اسم المصعد أو رقمه", true), text(i.type, 100, "نوع المصعد"), floorsOf(i.floors)])).rows[0].id;
}
export async function updateElevator(id: string, i: { name?: unknown; type?: unknown; floors?: unknown }): Promise<void> {
  if (!isUuid(id)) throw new HttpError(404, "المصعد غير موجود");
  // تعديل بيانات المصعد من ملف العميل يُكملها: لم يعد بديلاً
  const r = await db.query(`update elevators set name_or_number = $2, type = $3, floors = $4, needs_details = false where id = $1`,
    [id, text(i.name, 100, "اسم المصعد أو رقمه", true), text(i.type, 100, "نوع المصعد"), floorsOf(i.floors)]);
  if (!r.rowCount) throw new HttpError(404, "المصعد غير موجود (ربما حُذف)");
}
/** لا يُحذف مصعد عليه بلاغات أو مشمول بعقد (يُفك من العقد أولاً) */
export async function deleteElevator(id: string): Promise<string> {
  if (!isUuid(id)) throw new HttpError(404, "المصعد غير موجود");
  const u = (await db.query(`select (select count(*) from tickets where elevator_id = $1)::int as t, (select count(*) from contract_elevators_link where elevator_id = $1)::int as c`, [id])).rows[0];
  if (u.t > 0) throw new HttpError(409, "على هذا المصعد بلاغات مسجلة، فلا يُحذف حفاظاً على سجله.");
  if (u.c > 0) throw new HttpError(409, "المصعد مشمول بعقد. أزله من «مباني ومصاعد العقد» في العقد أولاً.");
  if ((await db.query(`select 1 from pm_schedules where elevator_id = $1 limit 1`, [id])).rowCount) throw new HttpError(409, "على هذا المصعد جدول صيانة وقائية. احذفه أو أبقِ المصعد حفاظاً على سجله.");
  const r = (await db.query(`delete from elevators where id = $1 returning name_or_number`, [id])).rows[0];
  if (!r) throw new HttpError(404, "المصعد غير موجود (ربما حُذف)");
  return r.name_or_number;
}

/* ---------------- العقد ← المصاعد المشمولة ---------------- */
type Q = Queryable;

/** مصاعد عميل للاختيار (البلاغ) */
export async function clientElevatorOptions(clientId: string): Promise<ElevatorOption[]> {
  if (!isUuid(clientId)) return [];
  const { rows } = await db.query(
    `select e.id, e.name_or_number, ${BUILDING_DISPLAY} as building from elevators e join buildings b on b.id = e.building_id where b.client_id = $1 order by b.name, b.label, e.name_or_number`, [clientId]);
  return rows.map((r) => ({ id: r.id, label: elevatorLabel(r.building, r.name_or_number), buildingName: r.building }));
}

/** يجمع صفوف المصاعد (مع مبانيها) في مبانٍ */
function groupByBuilding(rows: { b_id: string; b_name: string; b_address: string; id: string; serial: string; name: string; type: string; floors: number | null; needs_details: boolean; plate_serial: string }[]): BuildingElevators[] {
  const m = new Map<string, BuildingElevators>();
  for (const r of rows) {
    const b = m.get(r.b_id) ?? m.set(r.b_id, { id: r.b_id, name: r.b_name, address: r.b_address, elevators: [] }).get(r.b_id)!;
    b.elevators.push({ id: r.id, serial: r.serial, name: r.name, type: r.type, floors: r.floors, needsDetails: r.needs_details, plateSerial: r.plate_serial });
  }
  return [...m.values()];
}
const ELEV_COLS = `b.id as b_id, ${BUILDING_DISPLAY} as b_name, b.address as b_address, e.id, e.serial_number as serial, e.name_or_number as name, e.type, e.floors, e.needs_details, e.plate_serial`;

/** المصاعد المشمولة بالعقد، مجمّعة في مبانيها */
export async function contractElevators(rootId: string): Promise<BuildingElevators[]> {
  if (!isUuid(rootId)) return [];
  const { rows } = await db.query(
    `select ${ELEV_COLS} from contract_elevators_link l join elevators e on e.id = l.elevator_id join buildings b on b.id = e.building_id
      where l.contract_root_id = $1 order by ${ELEVATOR_ORDER}`, [rootId]);
  return groupByBuilding(rows);
}
/** كل مصاعد العميل مجمّعة في مبانيها (لنافذة «ربط مصاعد») */
export async function clientElevatorsByBuilding(clientId: string): Promise<BuildingElevators[]> {
  if (!isUuid(clientId)) return [];
  const { rows } = await db.query(
    `select ${ELEV_COLS} from elevators e join buildings b on b.id = e.building_id where b.client_id = $1 order by b.name, e.name_or_number, e.created_at`, [clientId]);
  return groupByBuilding(rows);
}

/* ---------------- تطابق «عدد المصاعد» والمصاعد المرتبطة (ترحيل 059) ---------------- */
// «عدد المصاعد» في نص العقد شرط تجاري مطبوع ومسعَّر، والمصاعد المرتبطة هي الحقيقة التشغيلية؛ يُفرض تطابقهما هنا عند الاعتماد
// والاستيراد والربط اليدوي. لا يُخمَّن أبداً أي المصاعد المقصود: ما زاد يُطلب اختياره، وما نقص يُكمَّل ببدائل needs_details.

export const elevatorsWord = (n: number) => (n === 0 ? "بلا مصاعد" : n === 1 ? "مصعد واحد" : n === 2 ? "مصعدان" : n <= 10 ? `${n} مصاعد` : `${n} مصعداً`);
/** أنواع ما لا يُحسم تلقائياً (جدول elevator_reconciliation) */
export type ElevatorReviewKind = "more_linked" | "building_has_more" | "multi_building" | "visit_history_positional";
const AGREEMENT_KINDS: ElevatorReviewKind[] = ["more_linked", "building_has_more", "multi_building"];

/** العدد المكتوب في أحدث مراجعة للعقد (المسودة قيد الإعداد إن وُجدت، فالاختيار يكون لها) */
async function latestRevision(rootId: string, q: Q) {
  return (await q.query(
    `select d.client_id, d.serial_number, d.project_location, d.internal_name, d.meta, r.renewal_of_contract_id as renews,
            case when coalesce(d.meta->>'elevatorsCount', '') ~ '^\\d{1,4}$' then least(1000, (d.meta->>'elevatorsCount')::int) else 0 end as typed
       from documents d join documents r on r.id = d.root_id
      where d.root_id = $1 and d.doc_type = 'contract' order by d.revision desc limit 1`, [rootId])).rows[0] as
    { client_id: string; serial_number: string | null; project_location: string | null; internal_name: string | null; meta: Record<string, unknown> & { attachments?: { floors?: unknown } }; renews: string | null; typed: number } | undefined;
}
/** مصاعد العقد بترتيبها الثابت */
const linkedOf = async (rootId: string, q: Q) => (await q.query(
  `select e.id, e.building_id from contract_elevators_link l join elevators e on e.id = l.elevator_id where l.contract_root_id = $1 order by ${ELEVATOR_ORDER}`, [rootId])).rows as { id: string; building_id: string }[];

/** الزيارات المجدولة التي لم يبدأ فحصها تأخذ مصاعد العقد الحالية (المكتملة والجارية تبقى بلقطتها) */
async function refreshScheduledVisits(rootId: string, q: Q) {
  const ids = (await linkedOf(rootId, q)).map((r) => r.id);
  if (!ids.length) return;
  await q.query(
    `update monthly_visits set elevator_ids = $2::uuid[], elevators_count = $3, version = version + 1, updated_at = now()
      where contract_root_id = $1 and status = 'scheduled' and jsonb_array_length(checklist) = 0 and elevator_ids is distinct from $2::uuid[]`,
    [rootId, ids, Math.min(1000, ids.length)]);
}
const closeAgreementReviews = (rootId: string, q: Q, by: string | null = null) => q.query(
  `update elevator_reconciliation set resolved_at = now(), resolved_by = $2 where contract_root_id = $1 and resolved_at is null and kind = any($3::text[])`,
  [rootId, by, AGREEMENT_KINDS]);

/** يستبدل المصاعد المشمولة بالعقد: بالعدد المكتوب في أحدث مراجعة بالضبط، وكلها من مباني عميل العقد */
export async function setContractElevators(rootId: string, elevatorIds: string[], by: string | null = null): Promise<number> {
  if (!isUuid(rootId)) throw new HttpError(404, "العقد غير موجود");
  const ids = [...new Set(elevatorIds.filter(isUuid))];
  if (ids.length > 1000) throw new HttpError(400, "المصاعد كثيرة جداً");
  return withTx(async (c) => {
    const d = await latestRevision(rootId, c);
    if (!d) throw new HttpError(404, "العقد غير موجود");
    if (d.typed > 0 && ids.length !== d.typed)
      throw new HttpError(400, `اختر ${elevatorsWord(d.typed)} بالضبط كما في العقد (المختار ${ids.length}). لتغيير العدد عدّل العقد بمراجعة جديدة.`);
    if (ids.length) {
      const own = Number((await c.query(`select count(*) n from elevators e join buildings b on b.id = e.building_id where e.id = any($1::uuid[]) and b.client_id = $2`, [ids, d.client_id])).rows[0].n);
      if (own !== ids.length) throw new HttpError(400, "أحد المصاعد ليس من مباني عميل هذا العقد");
    }
    await c.query(`delete from contract_elevators_link where contract_root_id = $1 and not (elevator_id = any($2::uuid[]))`, [rootId, ids]);
    if (ids.length) await c.query(`insert into contract_elevators_link (contract_root_id, elevator_id) select $1, unnest($2::uuid[]) on conflict do nothing`, [rootId, ids]);
    await refreshScheduledVisits(rootId, c);
    await closeAgreementReviews(rootId, c, by);
    return ids.length;
  });
}

export type ReconcileResult =
  | { status: "ok"; linked: number; created: number }
  | { status: "review"; kind: Exclude<ElevatorReviewKind, "visit_history_positional">; message: string };

/**
 * يجعل مصاعد العقد المرتبطة بعدد أحدث مراجعة له:
 *  - مساوٍ: لا شيء. أكثر: لا تخمين، يُطلب الاختيار.
 *  - أقل وبعضها مرتبط: يُكمَّل ببدائل (needs_details) في مبناها إن كان واحداً، وإلا يُطلب الاختيار.
 *  - لا شيء مرتبط: مبنى العقد (أصل التجديد، أو الاسم والموقع، أو «موقع العقد <الرقم>» بلا موقع) ومصاعده المسجلة + بدائل حتى العدد،
 *    إلا إن كان فيه مصاعد أكثر من العدد فيُطلب الاختيار.
 * mode = "strict" (الاعتماد، «مبنى من عقد»): ما يحتاج اختياراً يُرفض بخطأ 409 برسالة واضحة.
 * mode = "lenient" (الاستيراد): يُسجَّل في elevator_reconciliation ويُعاد { status: "review" }.
 */
export async function reconcileContractElevators(rootId: string, q?: PoolClient, mode: "strict" | "lenient" = "strict"): Promise<ReconcileResult> {
  const run = async (c: PoolClient): Promise<ReconcileResult> => {
    const d = await latestRevision(rootId, c);
    if (!d) throw new HttpError(404, "العقد غير موجود");
    const count = d.typed;
    if (!count) return { status: "ok", linked: 0, created: 0 };
    // قفل العميل: اعتمادان متزامنان لا يُنشئان المبنى نفسه مرتين
    await c.query(`select 1 from clients where id = $1 for update`, [d.client_id]);
    const linked = await linkedOf(rootId, c);
    const review = async (kind: Exclude<ElevatorReviewKind, "visit_history_positional">, message: string): Promise<ReconcileResult> => {
      if (mode === "strict") throw new HttpError(409, message);
      await c.query(
        `insert into elevator_reconciliation (contract_root_id, kind, typed, linked, detail) values ($1, $2, $3, $4, $5)
         on conflict (contract_root_id, kind) where resolved_at is null do nothing`, [rootId, kind, count, linked.length, message]);
      return { status: "review", kind, message };
    };
    if (linked.length === count) { await closeAgreementReviews(rootId, c); return { status: "ok", linked: count, created: 0 }; }
    if (linked.length > count)
      return review("more_linked", `يذكر العقد ${elevatorsWord(count)} والمرتبط به ${elevatorsWord(linked.length)}: اختر ${elevatorsWord(count)} من «المصاعد المشمولة» ثم اعتمد.`);

    let building: string | undefined;
    let existing: string[] = [];
    if (linked.length) {
      const buildings = [...new Set(linked.map((r) => r.building_id))];
      if (buildings.length > 1)
        return review("multi_building", `المصاعد المرتبطة (${linked.length}) في أكثر من مبنى وأقل من عدد العقد (${count}): اختر ${elevatorsWord(count)} من «المصاعد المشمولة» ثم اعتمد.`);
      building = buildings[0];
      existing = linked.map((r) => r.id);
      // في المبنى مصاعد مسجلة غير مرتبطة: قد يكون أحدها المقصود، فلا يُنشأ بديل ولا يُخمَّن الربط
      const others = Number((await c.query(`select count(*) n from elevators where building_id = $1 and not (id = any($2::uuid[]))`, [building, existing])).rows[0].n);
      if (others > 0) {
        const name = (await c.query(`select ${BUILDING_DISPLAY} as name from buildings b where b.id = $1`, [building])).rows[0]?.name ?? "";
        return review("building_has_more", `في مبنى «${name}» مصاعد مسجلة غير مرتبطة بالعقد، وعدده ${count} والمرتبط ${linked.length}: اختر ${elevatorsWord(count)} من «المصاعد المشمولة» ثم اعتمد.`);
      }
    } else {
      const location = (d.project_location ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
      const label = (d.internal_name ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
      if (d.renews) {
        // التجديد بلا ربط منقول: مبنى أول مصاعد العقد الأصلي (لنفس العميل)
        const orig = (await c.query(
          `select e.building_id from contract_elevators_link l join elevators e on e.id = l.elevator_id join buildings b on b.id = e.building_id
            where l.contract_root_id = $1 and b.client_id = $2 order by ${ELEVATOR_ORDER} limit 1`, [d.renews, d.client_id])).rows[0];
        building = orig?.building_id;
      }
      if (!building) {
        const all = (await c.query(
          `select b.id, b.name, b.label, exists (select 1 from elevators e join contract_elevators_link l on l.elevator_id = e.id where e.building_id = b.id) linked
             from buildings b where b.client_id = $1 order by b.created_at`, [d.client_id])).rows as { id: string; name: string; label: string; linked: boolean }[];
        // بلا موقع: مبنى باسم العقد نفسه، فيُعاد استعماله إن أُعيد الاعتماد ولا يُخلط بغيره
        const name = location || `موقع العقد ${d.serial_number ?? rootId.slice(0, 8)}`.slice(0, 200);
        const here = all.filter((b) => same(b.name, name));
        if (location && label) {
          building = here.find((b) => same(b.label, label))?.id ?? all.find((b) => !b.label.trim() && same(b.name, label))?.id;
          const free = building ? undefined : here.find((b) => !b.label.trim() && !b.linked);
          if (free) { building = free.id; await c.query(`update buildings set label = $2 where id = $1`, [free.id, label]); }
        } else {
          building = (here.find((b) => !b.label.trim()) ?? here[0])?.id;
        }
        building ??= (await c.query(`insert into buildings (client_id, name, label) values ($1, $2, $3) returning id`, [d.client_id, name, location ? label : ""])).rows[0].id as string;
      }
      existing = (await c.query(`select id from elevators where building_id = $1 order by created_at, name_or_number`, [building])).rows.map((r) => r.id as string);
      if (existing.length > count) {
        const b = (await c.query(`select ${BUILDING_DISPLAY} as name from buildings b where b.id = $1`, [building])).rows[0]?.name ?? "";
        return review("building_has_more", `في مبنى «${b}» ${elevatorsWord(existing.length)} مسجلة وعدد العقد ${count}: اختر ${elevatorsWord(count)} من «المصاعد المشمولة» ثم اعتمد.`);
      }
    }
    // البدائل: واحداً واحداً بالترتيب فتأخذ «مصعد N» أرقامها التسلسلية بالترتيب نفسه (serial_number من التسلسل، لا يُمرَّر)
    const type = String(d.meta?.elevatorType ?? "").trim().slice(0, 100);
    const f = Number.parseInt(String(d.meta?.attachments?.floors ?? ""), 10);
    const floors = Number.isInteger(f) && f >= 1 && f <= 300 ? f : null;
    const total = Number((await c.query(`select count(*) n from elevators where building_id = $1`, [building])).rows[0].n);
    let created = 0;
    for (let i = total + 1; existing.length < count; i++, created++)
      existing.push((await c.query(`insert into elevators (building_id, name_or_number, type, floors, needs_details) values ($1, $2, $3, $4, true) returning id`,
        [building, `مصعد ${i}`, type, floors])).rows[0].id);
    await c.query(`insert into contract_elevators_link (contract_root_id, elevator_id) select $1, unnest($2::uuid[]) on conflict do nothing`, [rootId, existing]);
    await refreshScheduledVisits(rootId, c);
    await closeAgreementReviews(rootId, c);
    return { status: "ok", linked: existing.length, created };
  };
  return q ? run(q) : withTx(run);
}

/** يكمل بيانات مصعد (البديل غالباً): لوحة الصانع والنوع والأدوار، فيزول وسم «بيانات ناقصة». الحقول غير المرسلة تبقى */
export async function fillElevatorDetails(id: string, i: { plateSerial?: unknown; type?: unknown; floors?: unknown }): Promise<void> {
  if (!isUuid(id)) throw new HttpError(404, "المصعد غير موجود");
  const plate = i.plateSerial === undefined ? null : text(i.plateSerial, 100, "رقم لوحة المصعد");
  const type = i.type === undefined ? null : text(i.type, 100, "نوع المصعد");
  const floors = i.floors === undefined || i.floors === "" ? undefined : floorsOf(i.floors);
  const r = await db.query(
    `update elevators set plate_serial = coalesce($2, plate_serial), type = coalesce($3, type),
            floors = case when $5::boolean then $4::int else floors end, needs_details = false where id = $1`,
    [id, plate, type, floors ?? null, floors !== undefined]);
  if (!r.rowCount) throw new HttpError(404, "المصعد غير موجود (ربما حُذف)");
}

/** «عدد المصاعد» في أحدث مراجعة للعقد (العدد الذي يُفرض عليه الاختيار) */
export async function latestElevatorsCount(rootId: string): Promise<number> {
  if (!isUuid(rootId)) return 0;
  return (await latestRevision(rootId, db))?.typed ?? 0;
}

/** المصاعد تحت الصيانة الآن: المرتبطة بعقود معتمدة فعّالة (أساس الحدود والفوترة لكل مصعد لاحقاً) */
export async function activeElevatorCount(): Promise<number> {
  return Number((await db.query(
    `select count(distinct l.elevator_id) n from contract_elevators_link l join contract_elevator_status s on s.root_id = l.contract_root_id where s.state = 'active'`)).rows[0].n);
}

export type ElevatorReview = { id: number; kind: ElevatorReviewKind; rootId: string; docId: string | null; serial: string | null; clientName: string; typed: number | null; linked: number | null; detail: string };
/** بنود المراجعة المفتوحة (rootId: لعقد واحد) */
export async function openElevatorReviews(rootId?: string): Promise<ElevatorReview[]> {
  const { rows } = await db.query(
    `select r.id, r.kind, r.contract_root_id, r.typed, r.linked, r.detail, d.id as doc_id, d.serial_number, coalesce(c.name, '') as client
       from elevator_reconciliation r
       left join lateral (select id, serial_number, client_id from documents where root_id = r.contract_root_id order by (status = 'confirmed') desc, revision desc limit 1) d on true
       left join clients c on c.id = d.client_id
      where r.resolved_at is null and ($1::uuid is null or r.contract_root_id = $1::uuid) order by r.created_at, r.id`, [rootId && isUuid(rootId) ? rootId : null]);
  return rows.map((r) => ({ id: Number(r.id), kind: r.kind, rootId: r.contract_root_id, docId: r.doc_id ?? null, serial: r.serial_number ?? null, clientName: r.client,
    typed: r.typed, linked: r.linked, detail: r.detail }));
}
export const ELEVATOR_REVIEW_LABEL: Record<ElevatorReviewKind, string> = {
  more_linked: "مصاعد مرتبطة أكثر من عدد العقد",
  building_has_more: "في مبنى العقد مصاعد أكثر من عدده",
  multi_building: "مصاعد ناقصة في أكثر من مبنى",
  visit_history_positional: "زيارات قديمة بترتيب المصاعد",
};

/** عقد للعميل يمكن سحب مبناه ومصاعده منه (أحدث مراجعة لكل عقد) */
export type ContractSource = {
  rootId: string; serial: string | null; status: "draft" | "confirmed" | "superseded"; internalName: string;
  location: string; elevatorsCount: number; elevatorType: string; linked: boolean; renews: boolean;
};

/** عقود العميل مع بيانات المبنى منها، و linked = مصاعده مرتبطة بالعقد مسبقاً (أُضيفت) */
export async function contractSources(clientId: string): Promise<ContractSource[]> {
  if (!isUuid(clientId)) return [];
  const { rows } = await db.query(
    `select distinct on (d.root_id) d.root_id, d.serial_number, d.status, coalesce(d.internal_name, '') internal_name, coalesce(d.project_location, '') location,
            coalesce(nullif(d.meta->>'elevatorsCount', ''), '0') elevators, coalesce(d.meta->>'elevatorType', '') elevator_type,
            exists (select 1 from contract_elevators_link l where l.contract_root_id = d.root_id) linked,
            (select r.renewal_of_contract_id is not null from documents r where r.id = d.root_id) renews
       from documents d where d.client_id = $1 and d.doc_type = 'contract'
      order by d.root_id, (d.status = 'confirmed') desc, d.revision desc`, [clientId]);
  return rows
    .map((r) => ({
      rootId: r.root_id, serial: r.serial_number, status: r.status, internalName: r.internal_name.trim(), location: r.location.replace(/\s+/g, " ").trim(),
      elevatorsCount: Math.max(0, Math.trunc(Number(r.elevators) || 0)), elevatorType: r.elevator_type.trim(), linked: r.linked, renews: Boolean(r.renews),
    }))
    .sort((a, b) => Number(a.linked) - Number(b.linked) || String(b.serial ?? "").localeCompare(String(a.serial ?? "")));
}

/**
 * «مبنى من عقد»: يسجّل مبنى العقد (باسم موقعه) ومصاعده بعدده ونوعه تحت العميل، ويربطها بالعقد (reconcileContractElevators).
 * يعيد عدد المصاعد المرتبطة، ويرفض برسالة واضحة ما لا يمكن سحبه.
 */
export async function buildingFromContract(clientId: string, rootId: string): Promise<number> {
  if (!isUuid(clientId) || !isUuid(rootId)) throw new HttpError(404, "العقد غير موجود");
  const src = (await contractSources(clientId)).find((x) => x.rootId === rootId);
  if (!src) throw new HttpError(404, "العقد غير موجود لهذا العميل");
  if (src.linked) throw new HttpError(409, "مبنى هذا العقد ومصاعده مضافة مسبقاً");
  if (!src.elevatorsCount) throw new HttpError(400, "العقد بلا «عدد المصاعد». أكمله في العقد أولاً.");
  // بلا موقع يُسجَّل باسم «موقع العقد <الرقم>»؛ وفي المبنى مصاعد أكثر من العدد => 409 برسالة الاختيار
  const r = await reconcileContractElevators(rootId);
  return r.status === "ok" ? r.linked : 0;
}

/** عقد المصعد للبلاغ: أحدث عقد معتمد فعّال يشمله (وإلا أحدث عقد يشمله) */
export async function elevatorContract(elevatorId: string): Promise<string | null> {
  const r = (await db.query(
    `select l.contract_root_id from contract_elevators_link l ${CONTRACT}
      where l.elevator_id = $1 order by ${ACTIVE} desc, d.id desc limit 1`, [elevatorId])).rows[0];
  return r?.contract_root_id ?? null;
}

/** مبنى العميل لاختياره في عرض السعر: «الاسم - الموقع» وعقده الفعّال */
export type BuildingChoice = { id: string; title: string; contract: { rootId: string; serial: string | null } | null };
export async function clientBuildingChoices(clientId: string): Promise<BuildingChoice[]> {
  return (await clientAssets(clientId)).map((b) => ({
    id: b.id, title: b.label ? `${b.label} - ${b.name}` : b.name,
    contract: b.activeContract ? { rootId: b.activeContract.rootId, serial: b.activeContract.serial } : null,
  }));
}
