import { pool, withTx, type Queryable } from "./db";
import { HttpError } from "./errors";
import { audit, confirmPasswordAttempt } from "./auth";
import { can, type SessionUser } from "./permissions";
import { todayRiyadh } from "./dates";
import type { Balance, PaymentStatus } from "./tracking-labels";

/**
 * «كم سُدِّد»: مصدر واحد هو السجل المالي (ترحيل 058). العرضان contract_balances وquote_balances في القاعدة يحسبان لكل عقد/عرض
 * معتمد: المستحق شامل الضريبة، والمطالَب به، والمقبوض، والمسدَّد خارج النظام (opening_paid)، والمتبقي والرصيد الدائن والحالة.
 * كل الشاشات والتقارير والتنبيهات تقرأ منهما؛ لا حالة سداد تُكتب يدوياً.
 */
export type DocKind = "contract" | "quote";
const VIEW: Record<DocKind, string> = { contract: "contract_balances", quote: "quote_balances" };
const TRACK: Record<DocKind, string> = { contract: "contract_tracking", quote: "quote_tracking" };
const LABEL: Record<DocKind, string> = { contract: "العقد", quote: "عرض السعر" };
const UUID = /^[0-9a-f-]{36}$/i;
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const n = (v: unknown) => Number(v ?? 0);

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- صف من العرض
export const balanceOf = (r: any): Balance => ({
  valueNet: n(r.value_net), vatRate: n(r.vat_rate), billable: n(r.billable), claimed: n(r.claimed), received: n(r.received),
  openingPaid: n(r.opening_paid), openingNote: r.opening_note ?? "", settled: n(r.settled), outstanding: n(r.outstanding), credit: n(r.credit),
  payment: r.payment as PaymentStatus,
});

/** رصيد وثيقة معتمدة، أو null إن لم تُعتمد بعد */
export async function getBalance(kind: DocKind, rootId: string, q: Queryable = pool): Promise<(Balance & { installmentsCovered: number | null }) | null> {
  if (!UUID.test(rootId)) return null;
  const r = (await q.query(`select * from ${VIEW[kind]} where root_id = $1`, [rootId])).rows[0];
  return r ? { ...balanceOf(r), installmentsCovered: kind === "contract" ? (r.installments_covered ?? null) : null } : null;
}

/* ---------------- تحصيل المتبقي كاملاً (زر «تم السداد») ---------------- */

/**
 * يسجّل تحصيل كل المتبقي في معاملة واحدة: يُكمل المطالبات المفتوحة (الأقدم أولاً)، ثم يُصدر مطالبة بالجزء غير المطالَب به
 * من المستحق ويحصّلها. قفل صف الوثيقة ثم صفوف مطالباتها يمنع التحصيل مرتين (طلبان متزامنان، أو مع تحصيل عادي).
 */
export async function settleRemaining(kind: DocKind, rootId: string, by: string, opts: { paidAt?: string; method?: string } = {}): Promise<{ amount: number; invoices: number }> {
  if (!UUID.test(rootId)) throw new HttpError(404, `${LABEL[kind]} غير موجود`);
  const paidOn = opts.paidAt && /^\d{4}-\d{2}-\d{2}$/.test(opts.paidAt) ? opts.paidAt : todayRiyadh();
  const method = (opts.method ?? "").replace(/\s+/g, " ").trim().slice(0, 50);
  return withTx(async (c) => {
    // الأقفال أولاً (صف الوثيقة ثم كل مطالباتها، كما يقفل recordPayment المطالبة)، ثم القراءة باستعلامات جديدة:
    // في READ COMMITTED كل استعلام بعد الحصول على القفل يرى ما التزمه غيره قبله، فلا يُحصَّل المتبقي مرتين
    if (!(await c.query(`select 1 from documents where id = $1 and doc_type = $2 for update`, [rootId, kind])).rows.length)
      throw new HttpError(404, `${LABEL[kind]} غير موجود`);
    const own = kind === "contract" ? `i.contract_root_id = $1 and i.quote_root_id is null` : `i.quote_root_id = $1`;
    await c.query(`select i.id from invoices i where ${own} order by i.id for update`, [rootId]);
    const b = (await c.query(`select * from ${VIEW[kind]} where root_id = $1`, [rootId])).rows[0];
    if (!b) throw new HttpError(409, `اعتمد ${LABEL[kind]} أولاً`);
    if (kind === "contract" && b.state === "cancelled") throw new HttpError(409, "العقد ملغي");
    if (n(b.outstanding) <= 0.004) throw new HttpError(409, `لا متبقٍ على ${LABEL[kind]}`);
    const open = (await c.query(
      `select i.id, i.client_id, i.amount - coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id), 0) as remaining
         from invoices i where ${own} order by i.issued_at, i.number`, [rootId])).rows.filter((r) => n(r.remaining) > 0.004);
    const pay = (invoiceId: string, clientId: string, amount: number) => c.query(
      `insert into payments (invoice_id, client_id, amount, payment_method, reference_number, paid_at, received_by)
       values ($1, $2, $3, $4, 'تسوية المتبقي', ($5::date + time '12:00') at time zone 'Asia/Riyadh', $6)`,
      [invoiceId, clientId, amount, method, paidOn, by]);
    let total = 0, count = 0;
    for (const r of open) { await pay(r.id, r.client_id, r2(n(r.remaining))); total += n(r.remaining); count++; }
    const unclaimed = r2(n(b.billable) - n(b.opening_paid) - n(b.claimed));
    if (unclaimed > 0.004) {
      const inv = (await c.query(
        `insert into invoices (client_id, contract_root_id, quote_root_id, amount, description, due_date, created_by)
         values ($1, $2, $3, $4, 'تسوية المتبقي من المستحق', $5::date, $6) returning id`,
        [b.client_id, kind === "contract" ? rootId : (await c.query(`select contract_root_id from quote_tracking where root_id = $1`, [rootId])).rows[0]?.contract_root_id ?? null,
         kind === "quote" ? rootId : null, unclaimed, paidOn, by])).rows[0];
      await pay(inv.id, b.client_id, unclaimed); total += unclaimed; count++;
    }
    return { amount: r2(total), invoices: count };
  });
}

/* ---------------- المسدَّد خارج النظام ---------------- */

/**
 * يضبط ما سُدِّد خارج السجل المالي (رصيد افتتاحي، أو استثناء موثَّق). لمن يملك payments.opening فقط، وبسبب مكتوب ورقمه السري
 * (قفل المحاولات نفسه في lib/auth.ts)، ويُسجَّل القديم والجديد والسبب في سجل العمليات، وتُغلق بنود المراجعة المفتوحة للوثيقة.
 * المبلغ من 0 إلى المستحق شامل الضريبة.
 */
export async function setOpeningPaid(me: SessionUser, input: { kind: DocKind; rootId: string; amount: unknown; reason: unknown; password: unknown },
  ctx: { ip: string | null; now?: Date }): Promise<{ before: number; after: number }> {
  if (!can(me, "payments.opening")) throw new HttpError(403, "ليست لديك صلاحية تسجيل المسدَّد خارج النظام");
  const kind = input.kind;
  if (kind !== "contract" && kind !== "quote") throw new HttpError(400, "نوع الوثيقة غير صالح");
  const reason = typeof input.reason === "string" ? input.reason.replace(/\s+/g, " ").trim() : "";
  if (!reason) throw new HttpError(400, "اكتب سبب التعديل");
  if (reason.length > 500) throw new HttpError(400, "السبب طويل جداً (500 حرف كحد أقصى)");
  const amount = r2(Number(input.amount));
  if (!Number.isFinite(amount) || amount < 0) throw new HttpError(400, "المبلغ يجب أن يكون صفراً أو أكثر");
  const b = await getBalance(kind, input.rootId);
  if (!b) throw new HttpError(404, `${LABEL[kind]} غير موجود أو لم يُعتمد بعد`);
  if (amount > b.billable + 0.004) throw new HttpError(400, `المبلغ أكبر من المستحق شامل الضريبة (${b.billable.toFixed(2)})`);
  if (typeof input.password !== "string" || !input.password) throw new HttpError(400, "أدخل الرقم السري");
  await confirmPasswordAttempt(me, input.password, "payments.opening", ctx);

  const before = await withTx(async (c) => {
    const prev = n((await c.query(`select opening_paid from ${TRACK[kind]} where root_id = $1 for update`, [input.rootId])).rows[0]?.opening_paid);
    await c.query(
      `insert into ${TRACK[kind]} (root_id, opening_paid, opening_note, opening_set_by, opening_set_at) values ($1, $2, $3, $4, now())
       on conflict (root_id) do update set opening_paid = excluded.opening_paid, opening_note = excluded.opening_note,
         opening_set_by = excluded.opening_set_by, opening_set_at = excluded.opening_set_at, updated_at = now()`,
      [input.rootId, amount, reason, me.id]);
    return prev;
  });
  const serial = (await pool.query(`select serial_number from documents where root_id = $1 and status = 'confirmed' limit 1`, [input.rootId])).rows[0]?.serial_number;
  await audit(me, "payments.opening", serial ?? input.rootId, `old=${before.toFixed(2)} new=${amount.toFixed(2)} reason=${reason}`);
  return { before, after: amount };
}
