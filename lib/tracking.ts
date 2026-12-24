import { pool, withTx, type Queryable } from "./db";
import { HttpError } from "./errors";
import { balanceOf } from "./balances";
import { DEFAULT_TRACKING, INSTALLMENTS_MAX, isContractState, type Tracking } from "./tracking-labels";


const DATE = /^\d{4}-\d{2}-\d{2}$/;
const d = (v: unknown) => (v ? String(v).slice(0, 10) : "");

/**
 * غياب الصف = القيم الافتراضية (العقد فعّال). حالة السداد والدفعات المغطّاة ورصيد العقد محسوبة من السجل المالي
 * (contract_balances، ترحيل 058)؛ لا عمود يدوي لها (حُذفت الأعمدة القديمة في 065).
 */
export async function getTracking(rootId: string, q: Queryable = pool): Promise<Tracking> {
  const [{ rows }, bal] = await Promise.all([
    q.query(`select payment_note, state, remind_on, cd_filed_at, cd_ref, cd_note, cd_ack_at, requires_periodic_visits, installments_total from contract_tracking where root_id = $1`, [rootId]),
    q.query(`select * from contract_balances where root_id = $1`, [rootId]),
  ]);
  const r = rows[0], b = bal.rows[0];
  const balance = b ? balanceOf(b) : null;
  const base: Tracking = r ? {
    ...DEFAULT_TRACKING, paymentNote: r.payment_note ?? "", state: r.state,
    remindOn: d(r.remind_on), cdFiledAt: d(r.cd_filed_at), cdRef: r.cd_ref ?? "", cdNote: r.cd_note ?? "", cdAckAt: d(r.cd_ack_at),
    periodicVisits: r.requires_periodic_visits, installmentsTotal: r.installments_total ?? 0,
  } : { ...DEFAULT_TRACKING };
  return { ...base, balance, paymentStatus: balance?.payment ?? "unpaid", installmentsPaid: b?.installments_covered ?? 0 };
}

const dateOrEmpty = (v: string | undefined, label: string) => {
  if (v === undefined) return undefined;
  if (v === "") return "";
  if (!DATE.test(v) || Number.isNaN(Date.parse(v))) throw new HttpError(400, `${label} غير صالح`);
  return v;
};

/** الحقول القابلة للحفظ. حالة السداد والدفعات المغطّاة محسوبة (لا تُكتب)، والمسدَّد خارج النظام له مساره (lib/balances.ts) */
export type TrackingPatch = Partial<Omit<Tracking, "paymentStatus" | "installmentsPaid" | "balance">>;

/** يُستدعى من حفظ المسودة (داخل معاملتها) ومن واجهة العقد المعتمد. الحقل غير المرسَل يبقى كما هو. */
export async function upsertTracking(q: Queryable, rootId: string, t: TrackingPatch) {
  const doc = (await q.query(`select doc_type from documents where id = $1`, [rootId])).rows[0];
  if (!doc) throw new HttpError(404, "العقد غير موجود");
  if (doc.doc_type !== "contract") throw new HttpError(400, "حالة السداد والعقد للعقود فقط");
  if (t.state !== undefined && !isContractState(t.state)) throw new HttpError(400, "حالة العقد غير صالحة");
  const note = t.paymentNote === undefined ? undefined : t.paymentNote.trim().slice(0, 500);
  const remindOn = dateOrEmpty(t.remindOn, "تاريخ التذكير");
  const cdFiledAt = dateOrEmpty(t.cdFiledAt, "تاريخ رفع المعاملة");
  const cdAckAt = dateOrEmpty(t.cdAckAt, "تاريخ التأكيد");

  const cur = await getTracking(rootId, q);
  const next = {
    paymentNote: note ?? cur.paymentNote, state: t.state ?? cur.state,
    remindOn: remindOn ?? cur.remindOn,
    cdFiledAt: cdFiledAt ?? cur.cdFiledAt,
    cdRef: t.cdRef === undefined ? cur.cdRef : t.cdRef.trim().slice(0, 100),
    cdNote: t.cdNote === undefined ? cur.cdNote : t.cdNote.trim().slice(0, 500),
    cdAckAt: cdAckAt ?? cur.cdAckAt,
    periodicVisits: t.periodicVisits ?? cur.periodicVisits,
    installmentsTotal: t.installmentsTotal ?? cur.installmentsTotal,
  };
  // خطة الدفعات: العدد 2..120 أو 0 (بلا خطة). المغطّى منها يُحسب من المبالغ المسدَّدة
  if (!Number.isInteger(next.installmentsTotal) || next.installmentsTotal < 0 || next.installmentsTotal === 1 || next.installmentsTotal > INSTALLMENTS_MAX)
    throw new HttpError(400, `عدد الدفعات من 2 إلى ${INSTALLMENTS_MAX}`);
  if (cdFiledAt === "") { next.cdRef = ""; next.cdNote = ""; next.cdAckAt = ""; }        // إلغاء الرفع يمسح بياناته
  await q.query(
    `insert into contract_tracking (root_id, payment_note, state, remind_on, cd_filed_at, cd_ref, cd_note, cd_ack_at, requires_periodic_visits, installments_total)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     on conflict (root_id) do update set payment_note = excluded.payment_note,
       state = excluded.state, remind_on = excluded.remind_on, cd_filed_at = excluded.cd_filed_at, cd_ref = excluded.cd_ref,
       cd_note = excluded.cd_note, cd_ack_at = excluded.cd_ack_at, requires_periodic_visits = excluded.requires_periodic_visits,
       installments_total = excluded.installments_total, updated_at = now()`,
    [rootId, next.paymentNote || null, next.state, next.remindOn || null, next.cdFiledAt || null,
     next.cdRef || null, next.cdNote || null, next.cdAckAt || null, next.periodicVisits, next.installmentsTotal || null]
  );
  // الزيارات المجدولة تُخفى ولا تُحذف؛ الموعد القادم يُصفَّر هنا ويُعاد حسابه عند إعادة التفعيل (generate_monthly_visits)
  if (!next.periodicVisits) await q.query(`update contract_tracking set next_visit_date = null where root_id = $1`, [rootId]);
}
export const setTracking = async (rootId: string, t: TrackingPatch) => {
  await withTx((c) => upsertTracking(c, rootId, t));
  // Run after commit so the global scheduler lock never conflicts with a document edit.
  await pool.query('select generate_monthly_visits()');
};
