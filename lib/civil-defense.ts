import { pool, withTx } from "./db";
import { storage } from "./storage";
import { afterCommitSweep, claimStored, discardStored, storeNew } from "./storage-gc";
import { HttpError } from "./errors";
import { isProofFile } from "./upload-check";

// مساندة الدفاع المدني: مناوبة 24 ساعة في مقر الدفاع المدني، ببدل للمندوب ومستند إثبات اختياري

export type SupportStatus = "scheduled" | "done" | "missed";
export type SupportProof = { name: string; type: string; size: number; url: string };
export type Support = {
  id: string; iso: string; agent: string; amount: string; paid: boolean; status: SupportStatus; center: string;
  proof?: SupportProof;
};
export type SupportInput = { iso: string; agent: string; amount: string; paid: boolean; status: SupportStatus; center: string };

export const PROOF_MAX_BYTES = 8 * 1024 * 1024;   // تحت حد 10 ميجابايت لجسم الطلب عبر proxy

const STATUSES: SupportStatus[] = ["scheduled", "done", "missed"];
const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

// رابط الملف يتغيّر مع كل رفع (v)، فلا يُعرض ملف قديم من ذاكرة المتصفح بعد الاستبدال
type Row = { id: string; iso: string; agent: string; amount: string; paid: boolean; status: SupportStatus; center: string; proof_name: string | null; proof_mime: string | null; proof_size: number | null; proof_v: string | null };
const toSupport = (r: Row): Support => ({
  id: r.id, iso: r.iso, agent: r.agent, amount: String(Number(r.amount)), paid: r.paid, status: r.status, center: r.center,
  proof: r.proof_name ? { name: r.proof_name, type: r.proof_mime!, size: r.proof_size!, url: `/api/civil-defense/${r.id}/proof?v=${r.proof_v}` } : undefined,
});
const SELECT = `select s.id, to_char(s.shift_date, 'YYYY-MM-DD') iso, s.agent, s.amount, s.paid, s.status, s.center,
    p.name proof_name, p.mime proof_mime, p.size proof_size, (extract(epoch from p.created_at) * 1000000)::bigint::text proof_v
  from civil_defense_supports s left join civil_defense_proofs p on p.support_id = s.id`;

export async function listSupports(): Promise<Support[]> {
  return (await pool.query(`${SELECT} order by s.shift_date, s.created_at`)).rows.map(toSupport);
}

/** المساندات المجدولة من اليوم فصاعداً (للوحة الملخص والتقويم) */
export async function upcomingSupports(today: string): Promise<Support[]> {
  return (await pool.query(`${SELECT} where s.status = 'scheduled' and s.shift_date >= $1::date order by s.shift_date, s.created_at`, [today])).rows.map(toSupport);
}

async function getSupport(id: string): Promise<Support> {
  const r = isUuid(id) ? (await pool.query(`${SELECT} where s.id = $1`, [id])).rows[0] : null;
  if (!r) throw new HttpError(404, "المساندة غير موجودة (ربما حُذفت)");
  return toSupport(r);
}

/** يتحقق من بيانات المساندة ويعيدها منظّفة */
export function checkSupportInput(v: Partial<SupportInput>): SupportInput {
  const iso = String(v.iso ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(Date.parse(iso))) throw new HttpError(400, "اختر تاريخ المساندة");
  const agent = String(v.agent ?? "").trim();
  if (!agent) throw new HttpError(400, "اكتب اسم المندوب");
  if (agent.length > 100) throw new HttpError(400, "اسم المندوب طويل جداً");
  const center = String(v.center ?? "").trim();
  if (center.length > 150) throw new HttpError(400, "اسم المركز طويل جداً");
  const raw = String(v.amount ?? "").trim() || "0";
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000) throw new HttpError(400, "البدل يجب أن يكون رقماً صحيحاً");
  const status = STATUSES.includes(v.status as SupportStatus) ? (v.status as SupportStatus) : "scheduled";
  // صرف البدل لا معنى له قبل إتمام المناوبة
  return { iso, agent, center, amount: String(amount), status, paid: status === "done" && v.paid === true };
}

export async function createSupport(input: SupportInput, by: string): Promise<Support> {
  const { rows } = await pool.query(
    `insert into civil_defense_supports (shift_date, agent, amount, paid, status, center, created_by) values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [input.iso, input.agent, input.amount, input.paid, input.status, input.center, by]);
  return getSupport(rows[0].id);
}

export async function updateSupport(id: string, input: SupportInput): Promise<Support> {
  if (!isUuid(id)) throw new HttpError(404, "المساندة غير موجودة (ربما حُذفت)");
  const { rowCount } = await pool.query(
    `update civil_defense_supports set shift_date=$2, agent=$3, amount=$4, paid=$5, status=$6, center=$7, updated_at=now() where id=$1`,
    [id, input.iso, input.agent, input.amount, input.paid, input.status, input.center]);
  if (!rowCount) throw new HttpError(404, "المساندة غير موجودة (ربما حُذفت)");
  return getSupport(id);
}

/** الحذف النهائي (الإثبات يُحذف معه). يعيد وصفاً للسجل؛ التحقق من المدير والرقم السري في مسار الـ API */
export async function deleteSupport(id: string): Promise<string> {
  const r = isUuid(id) ? (await pool.query(`delete from civil_defense_supports where id = $1 returning to_char(shift_date, 'YYYY-MM-DD') iso, agent`, [id])).rows[0] : null;
  if (!r) throw new HttpError(404, "المساندة غير موجودة (ربما حُذفت)");
  await afterCommitSweep();   // مستند الإثبات حُذف بالتسلسل ودخل ملفه طابور التنظيف
  return `${r.iso} ${r.agent}`;
}

export async function setSupportProof(id: string, f: { name: string; mime: string; data: Buffer } | null): Promise<Support> {
  await getSupport(id);
  if (!f) {
    await pool.query(`delete from civil_defense_proofs where support_id = $1`, [id]);
    await afterCommitSweep();
    return getSupport(id);
  }
  if (!isProofFile(f.mime, f.data)) throw new HttpError(400, "الملف يجب أن يكون صورة (JPG أو PNG أو WebP) أو PDF");
  if (f.data.length > PROOF_MAX_BYTES) throw new HttpError(400, "حجم الملف أكبر من 8 م.ب");
  const name = f.name.trim().slice(0, 200) || "إثبات";
  // ملف جديد بمفتاح جديد؛ الاستبدال يغيّر storage_key فيدخل القديم طابور التنظيف (المشغّل)
  const s = await storeNew("civil-defense", f.mime, f.data);
  try {
    await withTx(async (c) => {
      await c.query(
        `insert into civil_defense_proofs (support_id, name, mime, size, storage_key, sha256) values ($1, $2, $3, $4, $5, $6)
         on conflict (support_id) do update set name = excluded.name, mime = excluded.mime, size = excluded.size,
           storage_key = excluded.storage_key, sha256 = excluded.sha256, created_at = now()`,
        [id, name, f.mime, s.size, s.key, s.sha256]);
      await claimStored(c, s.key);
    });
  } catch (e) { await discardStored(s.key); throw e; }
  await afterCommitSweep();
  return getSupport(id);
}

export async function getSupportProof(id: string): Promise<{ name: string; mime: string; data: Buffer } | null> {
  if (!isUuid(id)) return null;
  const r = (await pool.query(`select name, mime, storage_key from civil_defense_proofs where support_id = $1`, [id])).rows[0];
  if (!r) return null;
  const f = await storage.get(r.storage_key);
  return f ? { name: r.name, mime: r.mime, data: f.data } : null;
}
