import { db, withTx } from "./db";
import { phoneKey } from "./phone";
import { HttpError } from "./errors";
import { isProofFile, PROOF_MIMES } from "./upload-check";
import { storage } from "./storage";
import { afterCommitSweep, claimStored, discardStored, storeNew } from "./storage-gc";
import type { QuoteStatus } from "./tracking-labels";

export type ClientRow = {
  id: string; name: string; vatNumber: string; address: string; contactPerson: string; phone: string; email: string;
  contracts: number; quotes: number; lastActivity: string | null; duplicate: boolean;
  /**
   * المباني والمصاعد المسجلة في ملف العميل إن وُجدت (مصدر واحد للحقيقة، كما في «مباني ومصاعد العقد»)؛
   * وإلا تقدير من عقوده المعتمدة غير الملغاة (آخر مراجعة لكل عقد): مواقعها المختلفة ومجموع «عدد المصاعد»
   */
  buildings: number; elevators: number;
  /** أرقام عقوده (كل المراجعات) وأرقامها القديمة، للبحث برقم عقد مثل 26-0011 أو 20/48 */
  contractNumbers: string[];
  /** ملاحظات داخلية لا تظهر في الوثائق */
  notes: string;
  /** الحظر (القائمة السوداء): متى ومن حظره ولماذا، وnull لغير المحظور */
  blacklisted: { at: string; by: string; reason: string } | null;
};
export type ClientDoc = {
  id: string; docType: "contract" | "quote"; state: "official" | "draft" | "revising"; serial: string | null; legacy: string | null; internalName: string | null; title: string; total: number; issueDate: string;
  /** حالة تنفيذ عرض السعر المعتمد (من متابعة العرض)، وnull للعقود والمسودات */
  execution: QuoteStatus | null;
};
export type BlacklistFile = { id: string; name: string; mime: string; size: number };
export type ClientInput = { name: string; vatNumber?: string; address?: string; contactPerson?: string; phone?: string; email?: string };

const arKey = (v: string) => v.toLowerCase().replace(/[ؐ-ًؚ-ٰٟـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/[^\p{L}\p{N}]/gu, "");
const norm = (v: string) => v.trim().replace(/\s+/g, " ");

/** كل العملاء مع عدد عقودهم وعروضهم، ووسم «مكرر محتمل» (اسم أو جوال متطابق مع عميل آخر) */
export async function listClients(q = ""): Promise<ClientRow[]> {
  const { rows } = await db.query(
    `select c.id, c.name, c.vat_number, c.address, c.contact_person, c.phone, c.email, c.notes, c.blacklisted_at, c.blacklist_reason, bu.display_name blacklisted_by,
            count(distinct d.root_id) filter (where d.doc_type = 'contract') contracts,
            count(distinct d.root_id) filter (where d.doc_type = 'quote') quotes,
            max(d.updated_at) last_activity, a.buildings, a.elevators,
            (select count(*) from buildings rb where rb.client_id = c.id)::int reg_buildings,
            (select count(*) from elevators re join buildings rb on rb.id = re.building_id where rb.client_id = c.id)::int reg_elevators,
            array_remove(array_agg(distinct d.serial_number) filter (where d.doc_type = 'contract'), null)
              || array_remove(array_agg(distinct d.legacy_contract_number) filter (where d.doc_type = 'contract'), null) contract_numbers
       from clients c left join documents d on d.client_id = c.id left join users bu on bu.id = c.blacklisted_by
       left join lateral (
         -- تقدير لعقود فعّالة لم يُربط بها أي مصعد بعد (قيد المراجعة)؛ ما عداها من سجل المباني والمصاعد وحده (ترحيل 059)
         select count(distinct coalesce(nullif(lower(btrim(x.project_location)), ''), x.root_id::text)) buildings,
                coalesce(sum(case when x.meta->>'elevatorsCount' ~ '^\\d{1,4}$' then least(1000, greatest(1, (x.meta->>'elevatorsCount')::int)) else 1 end), 0) elevators
           from (select distinct on (k.root_id) k.root_id, k.project_location, k.meta
                   from documents k left join contract_tracking t on t.root_id = k.root_id
                  where k.client_id = c.id and k.doc_type = 'contract' and k.status = 'confirmed' and coalesce(t.state, 'active') <> 'cancelled'
                    and not exists (select 1 from contract_elevators_link l where l.contract_root_id = k.root_id)
                  order by k.root_id, k.revision desc) x
       ) a on true
      group by c.id, bu.display_name, a.buildings, a.elevators order by c.name`
  );
  const nameKeys = new Map<string, number>(), phoneKeys = new Map<string, number>();
  for (const r of rows) {
    const nk = arKey(r.name ?? ""), pk = phoneKey(r.phone ?? "");
    if (nk) nameKeys.set(nk, (nameKeys.get(nk) ?? 0) + 1);
    if (pk) phoneKeys.set(pk, (phoneKeys.get(pk) ?? 0) + 1);
  }
  const all: ClientRow[] = rows.map((r) => ({
    id: r.id, name: r.name, vatNumber: r.vat_number ?? "", address: r.address ?? "", contactPerson: r.contact_person ?? "", phone: r.phone ?? "", email: r.email ?? "",
    contracts: Number(r.contracts), quotes: Number(r.quotes), contractNumbers: r.contract_numbers ?? [], buildings: r.reg_buildings + Number(r.buildings ?? 0), elevators: r.reg_elevators + Number(r.elevators ?? 0), lastActivity: r.last_activity ? new Date(r.last_activity).toISOString() : null,
    notes: r.notes ?? "", blacklisted: r.blacklisted_at ? { at: new Date(r.blacklisted_at).toISOString(), by: r.blacklisted_by ?? "", reason: r.blacklist_reason ?? "" } : null,
    duplicate: (nameKeys.get(arKey(r.name ?? "")) ?? 0) > 1 || (phoneKeys.get(phoneKey(r.phone ?? "")) ?? 0) > 1 && phoneKey(r.phone ?? "") !== "",
  }));
  const term = q.trim().toLowerCase();
  if (!term) return all;
  const k = arKey(term);
  return all.filter((c) => [c.name, c.phone, c.vatNumber, c.contactPerson, c.address, c.email, ...c.contractNumbers].some((f) => f.toLowerCase().includes(term)) || (k !== "" && arKey(c.name).includes(k)));
}

export async function getClient(id: string): Promise<{ client: ClientRow; docs: ClientDoc[]; blacklistFiles: BlacklistFile[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const client = (await listClients()).find((c) => c.id === id);
  if (!client) return null;
  const { rows } = await db.query(
    `select d.id, d.doc_type, d.status, d.parent_id, d.serial_number, d.legacy_contract_number, d.internal_name, d.title, d.total, d.issue_date,
            case when d.doc_type = 'quote' and d.status = 'confirmed' then coalesce(qt.status, 'prepared') end execution
       from documents d left join quote_tracking qt on qt.root_id = d.root_id
      where d.client_id = $1 and d.status <> 'superseded' order by d.created_at desc`, [id]);
  const docs: ClientDoc[] = rows.map((r) => ({
    id: r.id, docType: r.doc_type, serial: r.serial_number, legacy: r.legacy_contract_number ?? null, internalName: r.internal_name ?? null, title: r.title, total: Number(r.total), issueDate: String(r.issue_date).slice(0, 10),
    state: r.status === "confirmed" ? "official" : r.parent_id ? "revising" : "draft",
    execution: r.execution ?? null,
  }));
  const blacklistFiles: BlacklistFile[] = client.blacklisted
    ? (await db.query(`select id, name, mime, size from client_blacklist_files where client_id = $1 order by created_at, id`, [id])).rows
    : [];
  return { client, docs, blacklistFiles };
}

function clean(i: ClientInput) {
  const name = norm(i.name ?? "");
  if (!name) throw new HttpError(400, "اسم العميل مطلوب");
  if (name.length > 200) throw new HttpError(400, "اسم العميل طويل جداً");
  const f = (v?: string, max = 300) => norm(v ?? "").slice(0, max);
  return { name, vat: f(i.vatNumber, 50), address: f(i.address), contact: f(i.contactPerson, 120), phone: f(i.phone, 40), email: f(i.email, 120) };
}

/** إضافة عميل من صفحة العملاء (بلا وثائق بعد). المكرر المحتمل يُوسَم في القائمة ويُدمج لاحقاً */
export async function createClient(input: ClientInput): Promise<{ id: string }> {
  const c = clean(input);
  const { rows } = await db.query(
    `insert into clients (name, vat_number, address, contact_person, phone, email) values ($1,$2,$3,$4,$5,$6) returning id`,
    [c.name, c.vat || null, c.address || null, c.contact || null, c.phone || null, c.email || null]);
  return { id: rows[0].id };
}

export async function updateClient(id: string, input: ClientInput): Promise<void> {
  const c = clean(input);
  const r = await db.query(
    `update clients set name=$2, vat_number=$3, address=$4, contact_person=$5, phone=$6, email=$7, updated_at=now() where id=$1`,
    [id, c.name, c.vat || null, c.address || null, c.contact || null, c.phone || null, c.email || null]);
  if (r.rowCount === 0) throw new HttpError(404, "العميل غير موجود");
}

export async function setClientNotes(id: string, notes: string): Promise<void> {
  const v = notes.replace(/\r\n/g, "\n").trim();
  if (v.length > 5000) throw new HttpError(400, "الملاحظات طويلة جداً (الحد 5000 حرف)");
  const r = await db.query(`update clients set notes=$2, updated_at=now() where id=$1`, [id, v || null]);
  if (r.rowCount === 0) throw new HttpError(404, "العميل غير موجود");
}

/* ---------- القائمة السوداء ---------- */
export const BLACKLIST_MAX_FILES = 3;
export const BLACKLIST_MAX_BYTES = 3 * 1024 * 1024;   // ثلاثة ملفات × 3 ميجابايت تبقى تحت حد 10 ميجابايت لجسم الطلب عبر proxy
export const BLACKLIST_MIMES = PROOF_MIMES;
export type BlacklistUpload = { name: string; mime: string; data: Buffer };

/**
 * الحظر برفع سببه ومستنداته معاً في معاملة واحدة، أو رفعه بحذفها.
 * التحقق من المدير والرقم السري في مسار الـ API قبل الاستدعاء.
 */
/** يتحقق من سبب الحظر ومستنداته ويعيد السبب منظّفاً. يُستدعى قبل التحقق من الرقم السري، ومرة أخرى عند الحفظ */
export function checkBlacklistInput(reason: string, files: BlacklistUpload[]): string {
  const r = reason.replace(/\r\n/g, "\n").trim();
  if (!r) throw new HttpError(400, "اكتب سبب الحظر");
  if (r.length > 2000) throw new HttpError(400, "سبب الحظر طويل جداً (الحد 2000 حرف)");
  if (files.length > BLACKLIST_MAX_FILES) throw new HttpError(400, `الحد ${BLACKLIST_MAX_FILES} ملفات`);
  for (const f of files) {
    if (!isProofFile(f.mime, f.data)) throw new HttpError(400, `«${f.name}»: الصيغة غير مدعومة (صور JPG أو PNG أو WebP، أو PDF)`);
    if (f.data.length > BLACKLIST_MAX_BYTES) throw new HttpError(400, `«${f.name}»: الحجم أكبر من 3 ميجابايت`);
  }
  return r;
}

export async function setClientBlacklist(id: string, block: { by: string; reason: string; files: BlacklistUpload[] } | null): Promise<void> {
  if (block) block = { ...block, reason: checkBlacklistInput(block.reason, block.files) };
  if (!(await db.query(`select 1 from clients where id = $1`, [id])).rowCount) throw new HttpError(404, "العميل غير موجود");
  // الملفات تُرفع أولاً بحجز تنظيف، ثم المعاملة تستبدل الصفوف (القديمة تدخل طابور التنظيف بالمشغّل) وتثبّت الحجز
  const stored: { key: string; sha256: string; size: number; name: string; mime: string }[] = [];
  try {
    for (const f of block?.files ?? []) {
      // اسم الملف للعرض فقط: بلا مسار ولا محارف تحكم
      const name = f.name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 120) || "مستند";
      stored.push({ ...(await storeNew("blacklist", f.mime, f.data)), name, mime: f.mime });
    }
    await withTx(async (c) => {
      const r = await c.query(
        `update clients set blacklisted_at = $2, blacklisted_by = $3, blacklist_reason = $4, updated_at = now() where id = $1`,
        [id, block ? new Date() : null, block?.by ?? null, block?.reason ?? null]);
      if (r.rowCount === 0) throw new HttpError(404, "العميل غير موجود");
      await c.query(`delete from client_blacklist_files where client_id = $1`, [id]);
      for (const f of stored)
        await c.query(`insert into client_blacklist_files (client_id, name, mime, size, storage_key, sha256, created_at) values ($1,$2,$3,$4,$5,$6, clock_timestamp())`,
          [id, f.name, f.mime, f.size, f.key, f.sha256]);
      await claimStored(c, ...stored.map((f) => f.key));
    });
  } catch (e) { await discardStored(...stored.map((f) => f.key)); throw e; }
  await afterCommitSweep();
}

export async function getBlacklistFile(fileId: string): Promise<(BlacklistFile & { data: Buffer }) | null> {
  if (!/^[0-9a-f-]{36}$/i.test(fileId)) return null;
  const r = (await db.query(`select id, name, mime, size, storage_key from client_blacklist_files where id = $1`, [fileId])).rows[0];
  if (!r) return null;
  const f = await storage.get(r.storage_key);
  return f ? { id: r.id, name: r.name, mime: r.mime, size: r.size, data: f.data } : null;
}

/** دمج العميل from في into: تنتقل كل وثائقه (المعتمدة أيضاً) ويُكمَّل ما نقص من بيانات into، ثم يُحذف from */
export async function mergeClients(fromId: string, intoId: string): Promise<{ moved: number }> {
  const out = await mergeClientsTx(fromId, intoId);
  await afterCommitSweep();   // مستندات حظر محذوفة (إن وُجدت) دخلت طابور التنظيف
  return out;
}
async function mergeClientsTx(fromId: string, intoId: string): Promise<{ moved: number }> {
  if (fromId === intoId) throw new HttpError(400, "اختر عميلاً آخر للدمج فيه");
  return withTx(async (c) => {
    const two = (await c.query(`select * from clients where id = any($1::uuid[]) order by id for update`, [[fromId, intoId]])).rows;
    const from = two.find((r) => r.id === fromId), into = two.find((r) => r.id === intoId);
    if (!from || !into) throw new HttpError(404, "العميل غير موجود");
    const moved = (await c.query(`update documents set client_id=$2, updated_at=updated_at where client_id=$1`, [fromId, intoId])).rowCount ?? 0;
    await c.query(`update inspections set client_id=$2 where client_id=$1`, [fromId, intoId]);
    // الفواتير والمقبوضات تحمي عميلها (restrict)، فتنتقل مع وثائقه
    await c.query(`update invoices set client_id=$2 where client_id=$1`, [fromId, intoId]);
    await c.query(`update payments set client_id=$2 where client_id=$1`, [fromId, intoId]);
    // المباني (ومصاعدها) تحمي عميلها أيضاً، فتنتقل معه
    await c.query(`update buildings set client_id=$2 where client_id=$1`, [fromId, intoId]);
    // البلاغات أيضاً: بلا هذا يفرغ عميلها بحذف القديم فتختفي من بوابته
    await c.query(`update tickets set client_id=$2 where client_id=$1`, [fromId, intoId]);
    // مستخدمو البوابة يتبعون مبانيهم إلى العميل الباقي (وإلا حُذفوا مع القديم)
    await c.query(`update portal_users set client_id=$2 where client_id=$1`, [fromId, intoId]);
    const pick = (a: string | null, b: string | null) => (a && a.trim() ? a : b);
    // الحظر يبقى إن كان أحدهما محظوراً (الدمج لا يرفعه)، والملاحظات تُجمع
    const blocked = into.blacklisted_at ? into : from.blacklisted_at ? from : null;
    const notes = [into.notes, from.notes].map((n) => (n ?? "").trim()).filter(Boolean).join("\n\n") || null;
    await c.query(
      `update clients set vat_number=$2, address=$3, contact_person=$4, phone=$5, email=$6, notes=$7, blacklisted_at=$8, blacklisted_by=$9, blacklist_reason=$10, updated_at=now() where id=$1`,
      [intoId, pick(into.vat_number, from.vat_number), pick(into.address, from.address), pick(into.contact_person, from.contact_person), pick(into.phone, from.phone), pick(into.email, from.email),
        notes, blocked?.blacklisted_at ?? null, blocked?.blacklisted_by ?? null, blocked?.blacklist_reason ?? null]);
    // مستندات الحظر تتبع السجل الذي بقي حظره (مستندات غير المحظور، إن وُجدت من حظر سابق، لا معنى لها)
    if (blocked === from) {
      await c.query(`delete from client_blacklist_files where client_id=$1`, [intoId]);
      await c.query(`update client_blacklist_files set client_id=$2 where client_id=$1`, [fromId, intoId]);
    }
    await c.query(`delete from clients where id=$1`, [fromId]);
    return { moved };
  });
}

/** حذف عميل لا وثائق له (المسودات تُعدّ وثائق: احذفها أو انقلها بالدمج أولاً) */
export async function deleteClient(id: string): Promise<void> {
  const n = Number((await db.query(`select count(*) n from documents where client_id=$1`, [id])).rows[0].n);
  if (n > 0) throw new HttpError(409, `لهذا العميل ${n} وثيقة. لا يُحذف إلا بعد نقل وثائقه (دمجه في عميل آخر).`);
  const fin = Number((await db.query(`select (select count(*) from invoices where client_id=$1) + (select count(*) from payments where client_id=$1) n`, [id])).rows[0].n);
  if (fin > 0) throw new HttpError(409, "لهذا العميل فواتير أو مقبوضات مسجلة، فلا يُحذف حفاظاً على السجل المالي. ادمجه في عميل آخر بدل حذفه.");
  const sites = Number((await db.query(`select count(*) n from buildings where client_id=$1`, [id])).rows[0].n);
  if (sites > 0) throw new HttpError(409, "لهذا العميل مبانٍ ومصاعد مسجلة. احذفها أو ادمجه في عميل آخر.");
  // آخر خط: أي سجل آخر مرتبط بقيد restrict (مثل جدول أُضيف لاحقاً) يُرفض برسالة واضحة لا بخطأ خادم
  try {
    const r = await db.query(`delete from clients where id=$1`, [id]);
    if (r.rowCount === 0) throw new HttpError(404, "العميل غير موجود");
    await afterCommitSweep();
  } catch (e) {
    if ((e as { code?: string }).code === "23503") throw new HttpError(409, "لا يمكن حذف عميل له سجلات مرتبطة (مبانٍ أو عقود أو غيرها). ادمجه في عميل آخر بدل حذفه.");
    throw e;
  }
}
