import { pool, withTx, type Queryable } from "./db";
import { isPhotoFile } from "./upload-check";
import { storage } from "./storage";
import { afterCommitSweep, claimStored, discardStored, storeNew } from "./storage-gc";
import { todayRiyadh } from "./dates";
import { HttpError } from "./errors";
import { currentYearRiyadh } from "./serial";
import { contractTotals } from "./totals";
import {
  MAX_PHOTOS, MAX_PHOTO_BYTES, PHOTO_MIMES, isInspectionStatus, isExecutionComplete,
  DEFAULT_CHECK_ITEMS, templateSchema,
  type CheckItem, type InspectionExecution, type InspectionFull, type InspectionSchedule, type InspectionPrefill, type InspectionRow, type InspectionStatus,
} from "./inspection-types";

export * from "./inspection-types";

/* ---------- الترقيم: INS-2026-0001 (عدّاد لكل سنة، يُحجز داخل معاملة الإنشاء فلا فجوات) ---------- */
const PREFIX = "INS";
async function nextSerial(c: Queryable) {
  const year = currentYearRiyadh();
  const { rows } = await c.query(
    `insert into inspection_counters (year, last) values ($1, 1)
       on conflict (tenant_id, year) do update set last = inspection_counters.last + 1 returning last`, [year]);
  return `${PREFIX}-${year}-${String(rows[0].last).padStart(4, "0")}`;
}

const AT = `to_char(i.scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD"T"HH24:MI')`;

/** المرحلة الأولى: جدولة بالعميل والجوال والموقع والموعد فقط. العميل المحفوظ تُلتقط بقية بياناته */
export async function scheduleInspection(input: InspectionSchedule, userId?: string): Promise<string> {
  return withTx(async (c) => {
    const saved = input.clientId
      ? (await c.query(`select address, vat_number, contact_person, email from clients where id=$1`, [input.clientId])).rows[0]
      : null;
    if (input.clientId && !saved) throw new HttpError(400, "العميل المختار غير موجود");
    // المندوب يُحدَّد هنا، ونسبته الافتراضية تُطبَّق تلقائياً (تُعدَّل من صفحة المعاينة في المكتب)
    const agent = input.agentId
      ? (await c.query(`select default_percent from agents where id=$1 and active`, [input.agentId])).rows[0]
      : null;
    if (input.agentId && !agent) throw new HttpError(400, "المندوب المختار غير موجود أو موقوف");
    const client = {
      name: input.clientName, phone: input.phone, address: saved?.address ?? "", vatNumber: saved?.vat_number ?? "",
      contactPerson: saved?.contact_person ?? "", email: saved?.email ?? "",
    };
    const serial = await nextSerial(c);
    const r = await c.query(
      `insert into inspections (serial, client_id, client, map_url, scheduled_at, agent_id, commission_percent, created_by)
       values ($1,$2,$3::jsonb,$4,($5::timestamp at time zone 'Asia/Riyadh'),$6,$7,$8) returning id`,
      [serial, input.clientId || null, JSON.stringify(client), input.mapUrl, input.scheduledAt,
       input.agentId || null, agent?.default_percent ?? null, userId ?? null]);
    return r.rows[0].id as string;
  });
}

/**
 * المرحلة الثانية: حفظ نتائج الموقع (يجوز ناقصاً). حين تكتمل قائمة الفحص تصبح المجدولة مكتملة
 * (ولا تُمسّ حالة مقبولة/مرفوضة)، ومن حفظها يُسجَّل معايناً إن لم يُحدَّد. يعيد الحالة بعد الحفظ.
 */
export async function saveExecution(id: string, input: InspectionExecution, inspector: string): Promise<InspectionStatus> {
  const items = await getCheckItems();
  // بنود القالب الحالي فقط وبنصها وقت الفحص، والملاحظة لا تبقى إلا مع «ملاحظة»
  const checks = Object.fromEntries(items.filter((it) => input.checks[it.id]).map((it) => {
    const c = input.checks[it.id];
    return [it.id, { s: c.s, note: c.s === "issue" ? c.note ?? "" : "", label: it.label }];
  }));
  // رابط الموقع عمود مستقل ولا يتغير إلا إن أُرسل، وعدد المصاعد الفارغ يُحذف من البيانات بدل أن تبقى قيمته القديمة
  const { mapUrl, ...data } = input;
  const r = await pool.query(
    `update inspections set data = (data - 'elevatorsCount') || $2::jsonb, map_url = coalesce($5, map_url),
            status = case when $3 and status = 'scheduled' then 'done' else status end,
            inspector = coalesce(nullif(btrim(inspector), ''), $4), updated_at = now()
      where id = $1 returning status`,
    [id, JSON.stringify({ ...data, checks }), isExecutionComplete(items, checks), inspector, mapUrl ?? null]);
  if (r.rowCount === 0) throw new HttpError(404, "المعاينة غير موجودة");
  return r.rows[0].status;
}

export async function setInspectionStatus(id: string, status: InspectionStatus, reason?: string): Promise<void> {
  if (status === "rejected" && !reason?.trim()) throw new HttpError(400, "سبب الرفض مطلوب");
  const r = await pool.query(
    `update inspections set status=$2, data = case when $2 = 'rejected' then jsonb_set(data, '{rejectReason}', to_jsonb($3::text)) else jsonb_set(data, '{rejectReason}', '""') end, updated_at=now() where id=$1`,
    [id, status, (reason ?? "").trim().slice(0, 500)]);
  if (r.rowCount === 0) throw new HttpError(404, "المعاينة غير موجودة");
}

export async function rescheduleInspection(id: string, scheduledAt: string): Promise<void> {
  const r = await pool.query(
    `update inspections set scheduled_at = ($2::timestamp at time zone 'Asia/Riyadh'), updated_at = now() where id = $1`, [id, scheduledAt]);
  if (r.rowCount === 0) throw new HttpError(404, "المعاينة غير موجودة");
}

export async function deleteInspection(id: string): Promise<string | null> {
  const r = await pool.query(`delete from inspections where id=$1 returning serial`, [id]);
  if (r.rowCount === 0) throw new HttpError(404, "المعاينة غير موجودة");
  await afterCommitSweep();   // صورها حُذفت بالتسلسل وأُضيفت ملفاتها إلى طابور التنظيف (ترحيل 064)
  return r.rows[0].serial;
}

const uuidOk = (s: string) => /^[0-9a-f-]{36}$/i.test(s);

export async function getInspection(id: string): Promise<InspectionFull | null> {
  if (!uuidOk(id)) return null;
  const { rows } = await pool.query(
    `select i.*, ${AT} as at_local, a.name as agent_name,
            cd.id as c_doc, cd.serial_number as c_serial, cd.status as c_status,
            qd.id as q_doc, qd.serial_number as q_serial, qd.status as q_status
       from inspections i
       left join agents a on a.id = i.agent_id
       left join lateral (select id, serial_number, status from documents where root_id = i.contract_root_id order by revision desc limit 1) cd on true
       left join lateral (select id, serial_number, status from documents where root_id = i.quote_root_id order by revision desc limit 1) qd on true
      where i.id = $1`, [id]);
  const r = rows[0];
  if (!r) return null;
  const photos = (await pool.query(`select id, caption from inspection_photos where inspection_id=$1 order by created_at, id`, [id])).rows.map((x) => ({ id: x.id as string, caption: (x.caption ?? "") as string }));
  const cl = r.client ?? {};
  return {
    id: r.id, serial: r.serial, status: r.status, clientId: r.client_id ?? "",
    client: { name: cl.name ?? "", phone: cl.phone ?? "", address: cl.address ?? "", vatNumber: cl.vatNumber ?? "", contactPerson: cl.contactPerson ?? "", email: cl.email ?? "" },
    projectLocation: r.project_location ?? "", mapUrl: r.map_url ?? "", scheduledAt: r.at_local ?? "", inspector: r.inspector ?? "",
    agentId: r.agent_id ?? "", agentName: r.agent_name ?? "", commissionPercent: r.commission_percent == null ? null : Number(r.commission_percent),
    data: r.data ?? {},
    contract: r.contract_root_id && r.c_doc ? { rootId: r.contract_root_id, docId: r.c_doc, serial: r.c_serial, status: r.c_status } : null,
    quote: r.quote_root_id && r.q_doc ? { rootId: r.quote_root_id, docId: r.q_doc, serial: r.q_serial, status: r.q_status } : null,
    photos, createdAt: r.created_at.toISOString(), updatedAt: r.updated_at.toISOString(),
  };
}

export const INSPECTION_VIEWS = ["month", "converted", "today", "overdue"] as const;
export type InspectionView = (typeof INSPECTION_VIEWS)[number];
export const isInspectionView = (v: string): v is InspectionView => (INSPECTION_VIEWS as readonly string[]).includes(v);
export const INSPECTION_VIEW_LABEL: Record<InspectionView, string> = {
  month: "معاينات هذا الشهر",
  converted: "تحوّلت إلى عقود",
  today: "مجدولة اليوم",
  overdue: "متأخرة",
};
export type InspectionFilters = { q?: string; status?: string; agent?: string; page?: number; view?: string };
export const INSPECTIONS_PAGE_SIZE = 50;

export async function listInspections(f: InspectionFilters): Promise<{ rows: InspectionRow[]; total: number; counts: Record<InspectionStatus, number> }> {
  const where: string[] = [], p: unknown[] = [];
  if (f.q?.trim()) {
    p.push(`%${f.q.trim().replace(/[\\%_]/g, "\\$&")}%`);
    where.push(`(i.serial ilike $${p.length} or i.client->>'name' ilike $${p.length} or i.project_location ilike $${p.length} or i.inspector ilike $${p.length} or i.client->>'phone' ilike $${p.length})`);
  }
  if (f.status && isInspectionStatus(f.status)) { p.push(f.status); where.push(`i.status = $${p.length}`); }
  if (f.agent && uuidOk(f.agent)) { p.push(f.agent); where.push(`i.agent_id = $${p.length}`); }
  if (f.view && isInspectionView(f.view)) {
    const today = todayRiyadh();
    const month = `to_char(i.scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM') = $${p.length + 1}`;
    if (f.view === "month" || f.view === "converted") p.push(today.slice(0, 7));
    if (f.view === "month") where.push(month);
    if (f.view === "converted") where.push(`${month} and i.contract_root_id is not null`);
    if (f.view === "today" || f.view === "overdue") p.push(today);
    if (f.view === "today") where.push(`i.status = 'scheduled' and to_char(i.scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') = $${p.length}`);
    if (f.view === "overdue") where.push(`i.status = 'scheduled' and i.scheduled_at < now() and to_char(i.scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') < $${p.length}`);
  }
  const w = where.length ? `where ${where.join(" and ")}` : "";
  const page = Math.max(1, Math.trunc(f.page ?? 1));
  const { rows } = await pool.query(
    `select i.id, i.serial, i.status, i.client->>'name' as client_name, i.project_location, ${AT} as at_local, i.inspector,
            a.name as agent_name, i.data, i.contract_root_id, (select count(*) from inspection_photos ph where ph.inspection_id = i.id) as photos
       from inspections i left join agents a on a.id = i.agent_id ${w}
      order by i.scheduled_at desc nulls last, i.created_at desc
      limit ${INSPECTIONS_PAGE_SIZE} offset ${(page - 1) * INSPECTIONS_PAGE_SIZE}`, p);
  const total = Number((await pool.query(`select count(*) n from inspections i ${w}`, p)).rows[0].n);
  const counts = { scheduled: 0, done: 0, accepted: 0, rejected: 0 } as Record<InspectionStatus, number>;
  for (const r of (await pool.query(`select status, count(*) n from inspections group by status`)).rows) counts[r.status as InspectionStatus] = Number(r.n);
  return {
    total, counts,
    rows: rows.map((r) => ({
      id: r.id, serial: r.serial, status: r.status, clientName: r.client_name ?? "", projectLocation: r.project_location ?? "",
      scheduledAt: r.at_local ?? "", inspector: r.inspector ?? "", agentName: r.agent_name ?? "",
      elevatorsCount: r.data?.elevatorsCount ?? null, expectedTotal: contractTotals(r.data ?? {}).subtotal,
      contractRootId: r.contract_root_id, photoCount: Number(r.photos), rejectReason: r.data?.rejectReason ?? "",
    })),
  };
}

export async function listClientInspections(clientId: string) {
  const { rows } = await pool.query(
    `select i.id, i.serial, i.status, i.project_location, ${AT} as at_local from inspections i where i.client_id=$1 order by i.created_at desc`, [clientId]);
  return rows.map((r) => ({ id: r.id as string, serial: r.serial as string, status: r.status as InspectionStatus, projectLocation: (r.project_location ?? "") as string, scheduledAt: (r.at_local ?? "") as string }));
}

/* ---------- الصور ---------- */
export async function addPhoto(inspectionId: string, mime: string, data: Buffer): Promise<string> {
  if (!PHOTO_MIMES.includes(mime)) throw new HttpError(400, "الصيغة غير مدعومة (JPG أو PNG أو WebP)");
  // المحتوى نفسه يجب أن يطابق النوع المُعلن (ملف بامتداد أو نوع مزوَّر يُرفض)
  if (!isPhotoFile(mime, data)) throw new HttpError(400, "الملف ليس صورة JPG أو PNG أو WebP صالحة");
  if (data.length > MAX_PHOTO_BYTES) throw new HttpError(400, "حجم الصورة أكبر من 3 ميجابايت");
  // فحص مبدئي قبل الرفع (لا يُرفع ملف لمعاينة غير موجودة أو ممتلئة)، ثم يُعاد الفحص داخل المعاملة بقفل
  const check = async (q: Pick<typeof pool, "query">, lock: boolean) => {
    const ins = await q.query(`select id from inspections where id=$1${lock ? " for update" : ""}`, [inspectionId]);
    if (ins.rowCount === 0) throw new HttpError(404, "المعاينة غير موجودة");
    const n = Number((await q.query(`select count(*) n from inspection_photos where inspection_id=$1`, [inspectionId])).rows[0].n);
    if (n >= MAX_PHOTOS) throw new HttpError(400, `الحد الأقصى ${MAX_PHOTOS} صورة لكل معاينة`);
  };
  if (!uuidOk(inspectionId)) throw new HttpError(404, "المعاينة غير موجودة");
  await check(pool, false);
  const f = await storeNew("inspection-photos", mime, data);
  try {
    return await withTx(async (c) => {
      await check(c, true);
      const r = await c.query(`insert into inspection_photos (inspection_id, mime, size, storage_key, sha256) values ($1,$2,$3,$4,$5) returning id`,
        [inspectionId, mime, f.size, f.key, f.sha256]);
      await claimStored(c, f.key);
      return r.rows[0].id as string;
    });
  } catch (e) { await discardStored(f.key); throw e; }
}
export async function getPhoto(id: string): Promise<{ mime: string; data: Buffer } | null> {
  if (!uuidOk(id)) return null;
  const r = (await pool.query(`select mime, storage_key from inspection_photos where id=$1`, [id])).rows[0];
  if (!r) return null;
  const f = await storage.get(r.storage_key);
  return f ? { mime: r.mime, data: f.data } : null;
}
export async function deletePhoto(id: string): Promise<void> {
  if (!uuidOk(id)) throw new HttpError(404, "الصورة غير موجودة");
  const r = await pool.query(`delete from inspection_photos where id=$1`, [id]);
  if (r.rowCount === 0) throw new HttpError(404, "الصورة غير موجودة");
  await afterCommitSweep();
}

/* ---------- التحويل إلى عقد / عرض سعر ---------- */
export function toPrefill(i: InspectionFull): InspectionPrefill {
  return {
    id: i.id, serial: i.serial,
    client: { ...(i.clientId ? { id: i.clientId } : {}), name: i.client.name, vatNumber: i.client.vatNumber, address: i.client.address, contactPerson: i.client.contactPerson, phone: i.client.phone, email: i.client.email },
    projectLocation: i.projectLocation, data: i.data, agentId: i.agentId, percent: i.commissionPercent,
  };
}

/** بعد حفظ عقد/عرض من معاينة: يربطهما بها ويحدّث حالتها (العقد => مقبولة، العرض => مكتملة إن كانت مجدولة) */
export async function linkInspection(inspectionId: string, docId: string, docType: "contract" | "quote"): Promise<void> {
  const d = (await pool.query(`select root_id, client_id from documents where id=$1`, [docId])).rows[0];
  if (!d) return;
  if (docType === "contract")
    await pool.query(
      `update inspections set contract_root_id=$2, client_id=coalesce(client_id,$3),
              status=case when status in ('scheduled','done') then 'accepted' else status end, updated_at=now() where id=$1`, [inspectionId, d.root_id, d.client_id]);
  else
    await pool.query(
      `update inspections set quote_root_id=$2, client_id=coalesce(client_id,$3),
              status=case when status='scheduled' then 'done' else status end, updated_at=now() where id=$1`, [inspectionId, d.root_id, d.client_id]);
}

/** معاينات تنبيهية: مجدولة موعدها اليوم أو غداً أو فات */
export async function inspectionNoticeRows(today: string) {
  const { rows } = await pool.query(
    `select i.id, i.serial, i.client->>'name' as client, i.project_location, i.inspector,
            to_char(i.scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') as day, to_char(i.scheduled_at at time zone 'Asia/Riyadh', 'HH24:MI') as hm
       from inspections i where i.status = 'scheduled' and i.scheduled_at is not null order by i.scheduled_at`);
  return rows as { id: string; serial: string; client: string; project_location: string | null; inspector: string | null; day: string; hm: string }[];
}

/* ---------- تعليق الصورة ---------- */
export async function setPhotoCaption(id: string, caption: string): Promise<void> {
  if (!uuidOk(id)) throw new HttpError(404, "الصورة غير موجودة");
  const r = await pool.query(`update inspection_photos set caption=$2 where id=$1`, [id, caption.trim().slice(0, 120) || null]);
  if (r.rowCount === 0) throw new HttpError(404, "الصورة غير موجودة");
}

/* ---------- قالب قائمة الفحص (قابل للتعديل) ---------- */
const TEMPLATE_KEY = "inspection_checks";
export async function getCheckItems(): Promise<CheckItem[]> {
  const r = (await pool.query(`select value from app_settings where key=$1`, [TEMPLATE_KEY])).rows[0];
  const parsed = r ? templateSchema.safeParse(r.value) : null;
  return parsed?.success ? parsed.data.items.map((i) => ({ id: i.id!, label: i.label })) : DEFAULT_CHECK_ITEMS;
}
/** يحفظ القالب. البند الجديد يأخذ معرّفاً جديداً لا يتكرر أبداً (حتى لا يرث إجابات بند محذوف) */
export async function saveCheckItems(items: { id?: string; label: string }[]): Promise<CheckItem[]> {
  const cur = await getCheckItems();
  const used = new Set<number>([...cur.map((i) => Number(i.id)), ...DEFAULT_CHECK_ITEMS.map((i) => Number(i.id))]);
  const seen = new Set<string>();
  const stored = (await pool.query(`select value->>'maxId' as m from app_settings where key=$1`, [TEMPLATE_KEY])).rows[0]?.m;
  let next = Math.max(...used, Number(stored) || 0) + 1;
  const out: CheckItem[] = items.map((i) => {
    const id = i.id && !seen.has(i.id) ? i.id : String(next++);
    seen.add(id);
    return { id, label: i.label };
  });
  // العدّاد الدائم: أكبر معرّف استُعمل يوماً
  const hi = Math.max(next - 1, ...out.map((i) => Number(i.id)));
  await pool.query(
    `insert into app_settings (key, value, updated_at) values ($1, $2::jsonb, now()) on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()`,
    [TEMPLATE_KEY, JSON.stringify({ items: out, maxId: hi })]);
  return out;
}
export async function resetCheckItems(): Promise<void> { await pool.query(`delete from app_settings where key=$1`, [TEMPLATE_KEY]); }

/* ---------- أسماء الموظفين (اقتراحات خانة المعاين) ---------- */
export async function listStaffNames(): Promise<string[]> {
  return (await pool.query(`select display_name from users where active order by display_name`)).rows.map((r) => r.display_name as string);
}

/** تعارض المواعيد في العرض الأسبوعي: نفس المعاين خلال ساعة */
export const CONFLICT_MINUTES = 60;
/* ---------- العرض الأسبوعي ---------- */
export type WeekItem = { id: string; serial: string; status: InspectionStatus; client: string; location: string; inspector: string; day: string; hm: string; conflict: boolean };
export async function listWeek(start: string): Promise<WeekItem[]> {
  const { rows } = await pool.query(
    `select i.id, i.serial, i.status, i.client->>'name' as client, i.project_location, i.inspector,
            to_char(i.scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') as day, to_char(i.scheduled_at at time zone 'Asia/Riyadh', 'HH24:MI') as hm,
            extract(epoch from i.scheduled_at) as ep
       from inspections i
      where i.scheduled_at >= ($1::date::timestamp at time zone 'Asia/Riyadh') and i.scheduled_at < (($1::date + 7)::timestamp at time zone 'Asia/Riyadh')
      order by i.scheduled_at`, [start]);
  const items = rows.map((r) => ({ id: r.id, serial: r.serial, status: r.status as InspectionStatus, client: r.client ?? "", location: r.project_location ?? "", inspector: r.inspector ?? "", day: r.day, hm: r.hm, ep: Number(r.ep), conflict: false }));
  for (const a of items) for (const b of items)
    if (a !== b && a.status === "scheduled" && b.status === "scheduled" && a.inspector.trim() && a.inspector.trim().toLowerCase() === b.inspector.trim().toLowerCase() && Math.abs(a.ep - b.ep) <= CONFLICT_MINUTES * 60) a.conflict = true;
  return items.map(({ ep, ...x }) => x);
}

/* ---------- مؤشرات لوحة المعلومات ---------- */
export type InspectionStats = { month: number; converted: number; today: number; overdue: number; rejected: number; reasons: { reason: string; n: number }[] };
export async function inspectionStats(today: string): Promise<InspectionStats> {
  const ym = today.slice(0, 7);
  const q = async (sql: string, p: unknown[] = []) => Number((await pool.query(sql, p)).rows[0].n);
  const inMonth = `to_char(scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM') = $1`;
  const reasons = (await pool.query(
    `select data->>'rejectReason' as reason, count(*) n from inspections where status='rejected' and coalesce(data->>'rejectReason','') <> '' group by 1 order by n desc, 1 limit 5`)).rows;
  return {
    month: await q(`select count(*) n from inspections where ${inMonth}`, [ym]),
    converted: await q(`select count(*) n from inspections where ${inMonth} and contract_root_id is not null`, [ym]),
    today: await q(`select count(*) n from inspections where status='scheduled' and to_char(scheduled_at at time zone 'Asia/Riyadh','YYYY-MM-DD') = $1`, [today]),
    overdue: await q(`select count(*) n from inspections where status='scheduled' and scheduled_at < now() and to_char(scheduled_at at time zone 'Asia/Riyadh','YYYY-MM-DD') < $1`, [today]),
    rejected: await q(`select count(*) n from inspections where status='rejected'`),
    reasons: reasons.map((r) => ({ reason: r.reason as string, n: Number(r.n) })),
  };
}
