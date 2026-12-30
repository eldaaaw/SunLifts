import { db, withTx, type Queryable } from "./db";
import { HttpError } from "./errors";
import { notifier, sendSmsToAll } from "./notify";
import { forEachTenant } from "./tenants";
import { notifyUser } from "./user-notifications";
import { openTickets, lockTicket, moveLocked, readTicket, ticketEvent } from "./tickets-db";
import type { Ticket } from "./tickets";
import { LEVEL_LABEL, REASON_LABEL, slaOf, type DispatchAction, type DispatchEvent, type Escalation, type EscalationLevel, type Milestone } from "./dispatch-types";

/**
 * توزيع البلاغات وتصعيدها (ترحيل 012). كل ما هنا داخلي: لا يصل شيء منه إلى بوابة العملاء (lib/portal-data.ts).
 *  - التصعيد عند انتهاء مهلة المرحلة المنتظرة (المستوى الأول)، ثم 150% منها (الثاني)، ثم 200% (الإدارة)، أو يدوياً بسبب مكتوب.
 *  - ticket_escalations يمنع التكرار: مرة لكل (بلاغ، دورة فتح، سبب، مستوى). بلاغ اكتُشف متأخراً جداً يُصعَّد لأعلى مستوى بلغه مباشرة.
 */
export const MAX_SMS_ATTEMPTS = 3;

/* ---------------- إجراءات الموزّع والفني ---------------- */
export async function dispatchTicket(id: string, a: DispatchAction, by: string): Promise<Ticket> {
  const t = await withTx(async (c) => {
    const cur = await lockTicket(c, id);
    if (a.action === "note") { await ticketEvent(c, id, { kind: "note", note: a.note }, by); return cur; }
    if (cur.status === "resolved") throw new HttpError(409, "البلاغ مغلق. أعد فتحه أولاً.");
    if (a.action === "arrive") return cur.status === "open" ? moveLocked(c, id, "visited", by) : cur;
    if (a.action === "acknowledge") {
      if (cur.acknowledgedAt) return cur;                       // ضغطتان متزامنتان: يبقى وقت الأولى
      await c.query(`update tickets set acknowledged_at = now(), updated_at = now() where id = $1`, [id]);
      await ticketEvent(c, id, { kind: "acknowledged" }, by);
    } else if (a.action === "priority") {
      if (cur.priority === a.priority) return cur;
      await c.query(`update tickets set priority = $2, updated_at = now() where id = $1`, [id, a.priority]);
      await ticketEvent(c, id, { kind: "priority", from: cur.priority, to: a.priority }, by);
    } else {
      const r = await c.query(
        `insert into ticket_escalations (ticket_id, cycle, reason, level, note, created_by, sms_status) values ($1, $2, 'manual', $3, $4, $5, $6)
         on conflict on constraint ticket_escalations_once do nothing returning id`, [id, cur.reopenCount, a.level, a.note, by, notifier() ? "pending" : "none"]);
      if (!r.rowCount) throw new HttpError(409, `صُعِّد هذا البلاغ يدوياً إلى «${LEVEL_LABEL[a.level]}» من قبل`);
      await tell([{ number: cur.number, client: cur.client, receiver: cur.receiverUserId, reason: "manual", level: a.level, note: a.note }], c, by);
    }
    return readTicket(c, id);
  });
  // الرسالة بعد الالتزام: تعذّرها لا يُلغي التصعيد، والمهمة الدورية تعيدها
  if (a.action === "escalate") await deliverEscalationSms().catch((e) => console.error("[dispatch] sms:", (e as Error).message));
  return t;
}

const NAME = `coalesce(nullif(u.display_name, ''), u.username, '')`;
/** سجل التوزيع وتصعيدات البلاغ (للموظفين) */
export async function ticketLog(id: string): Promise<{ events: DispatchEvent[]; escalations: Escalation[] }> {
  const [ev, es] = await Promise.all([
    db.query(`select e.*, ${NAME} as by from ticket_dispatch_events e left join users u on u.id = e.created_by where e.ticket_id = $1 order by e.created_at desc, e.id limit 200`, [id]),
    db.query(`select e.*, ${NAME} as by, e.cycle < t.reopen_count as past from ticket_escalations e join tickets t on t.id = e.ticket_id left join users u on u.id = e.created_by where e.ticket_id = $1 order by e.created_at desc, e.level desc`, [id]),
  ]);
  return {
    events: ev.rows.map((r) => ({ id: r.id, kind: r.kind, from: r.from_value, to: r.to_value, note: r.note, by: r.by, at: r.created_at.toISOString() })),
    escalations: es.rows.map((r) => ({ id: r.id, reason: r.reason, level: r.level, note: r.note, by: r.by, at: r.created_at.toISOString(), past: r.past })),
  };
}

/* ---------------- المهلة والتصعيد ---------------- */
type Raised = { number: number; client: string; receiver: string | null; reason: Milestone | "manual"; level: EscalationLevel; note?: string };
type Staff = { id: string; phone: string | null; admin: boolean; view: boolean; dispatch: boolean };
const staff = async (q: Queryable): Promise<Staff[]> => (await q.query(
  `select u.id, u.phone, r.is_admin as admin, 'tickets.view' = any(r.permissions) as view, 'tickets.dispatch' = any(r.permissions) as dispatch
     from users u join roles r on r.id = u.role_id where u.active order by u.id`)).rows;
/** الأول: المستلم (أو من يتابع البلاغات إن لم يكن لها مستلم). الثاني: + الموزّعون. الثالث: + الإدارة. مستوى بلا أحد يصل إلى الإدارة */
export function recipientsOf(x: Pick<Raised, "receiver" | "level">, users: Staff[]): string[] {
  const admins = users.filter((u) => u.admin), own = users.filter((u) => u.id === x.receiver && (u.view || u.admin));
  const or = (a: Staff[], b: Staff[]) => (a.length ? a : b);
  const l1 = or(own, or(users.filter((u) => u.view && !u.admin), admins)), l2 = or(users.filter((u) => u.dispatch && !u.admin), admins);
  return [...new Set([...l1, ...(x.level >= 2 ? l2 : []), ...(x.level >= 3 ? admins : [])].map((u) => u.id))];
}
const countPhrase = (n: number) => (n === 1 ? "بلاغ" : n === 2 ? "بلاغين" : n <= 10 ? `${n} بلاغات` : `${n} بلاغاً`);
/** بلاغ واحد: رقمه وعميله وسببه. أكثر: عددها بحسب السبب وأعلى مستوى */
export function escalationText(list: Raised[]): string {
  const top = LEVEL_LABEL[Math.max(...list.map((x) => x.level)) as EscalationLevel];
  if (list.length === 1) { const x = list[0]; return `تصعيد البلاغ #${x.number} (${top}): ${REASON_LABEL[x.reason]}${x.note ? ` — ${x.note}` : ""} · ${x.client}`; }
  const parts = (["acknowledge", "arrive", "resolve", "manual"] as const).map((r) => [r, list.filter((x) => x.reason === r).length] as const).filter(([, n]) => n);
  return `تصعيد ${countPhrase(list.length)} (${top}): ${parts.map(([r, n]) => `${REASON_LABEL[r]} ${n}`).join("، ")}`;
}
/** كل موظف يصله ملخص واحد بما يخصه */
function byRecipient(list: Raised[], users: Staff[]): Map<Staff, Raised[]> {
  const out = new Map<Staff, Raised[]>();
  for (const x of list) { const ids = new Set(recipientsOf(x, users)); for (const u of users) if (ids.has(u.id)) out.set(u, [...(out.get(u) ?? []), x]); }
  return out;
}
async function tell(list: Raised[], c: Queryable, actorId?: string) {
  for (const [u, mine] of byRecipient(list, await staff(c)))
    if (u.id !== actorId) await notifyUser({ userId: u.id, actorId, kind: "ticket.escalation", title: escalationText(mine), href: "/tickets/dispatch" }, c);
}

/** يصعّد ما تجاوز مهلته ويُشعر أصحابه في معاملة واحدة. يعيد عدد التصعيدات الجديدة */
export async function queueEscalations(now = Date.now()): Promise<number> {
  return withTx(async (c) => {
    const due = (await openTickets(c, true)).flatMap((t) => { const s = slaOf(t, now); return s?.level ? [{ t, s, level: s.level }] : []; });
    if (!due.length) return 0;
    const fresh = (await c.query(
      `insert into ticket_escalations (ticket_id, cycle, reason, level, due_at, sms_status)
       select x.id, x.cycle, x.reason, x.level, x.due, $6 from unnest($1::uuid[], $2::int[], $3::text[], $4::smallint[], $5::timestamptz[]) x(id, cycle, reason, level, due)
        where not exists (select 1 from ticket_escalations e where e.ticket_id = x.id and e.cycle = x.cycle and e.reason = x.reason and e.level >= x.level)
       on conflict on constraint ticket_escalations_once do nothing returning ticket_id`,
      [due.map((d) => d.t.id), due.map((d) => d.t.reopenCount), due.map((d) => d.s.milestone), due.map((d) => d.level), due.map((d) => d.s.dueAt), notifier() ? "pending" : "none"])).rows.map((r) => r.ticket_id as string);
    if (fresh.length) await tell(due.filter((d) => fresh.includes(d.t.id)).map((d) => ({ number: d.t.number, client: d.t.client, receiver: d.t.receiverUserId, reason: d.s.milestone, level: d.level })), c);
    return fresh.length;
  });
}

/**
 * رسائل SMS لما لم يُرسل، ملخص واحد لكل موظف. الصفوف تُحجز («sending») وتُلتزم قبل الإرسال فلا ترسل مهمتان الرسالة نفسها،
 * والفشل المؤكد يُعاد حتى MAX_SMS_ATTEMPTS. بلاغ أُغلق قبل إرسال رسالته لا يُرسل عنه.
 */
export async function deliverEscalationSms(): Promise<number> {
  if (!notifier()) return 0;
  const { rows } = await db.query(
    `update ticket_escalations e set sms_status = 'sending', sms_attempts = sms_attempts + 1, sms_at = now() from tickets t
      where t.id = e.ticket_id and e.id in (select id from ticket_escalations where sms_status = 'pending' or (sms_status = 'failed' and sms_attempts < ${MAX_SMS_ATTEMPTS}) for update skip locked)
      returning e.id, e.reason, e.level, e.note, e.created_by, t.number, t.client, t.receiver_user_id as receiver, t.status`);
  const users = rows.length ? await staff(db) : [];
  const live = rows.filter((r) => r.status !== "resolved"), done = new Map<string, "sent" | "failed">();
  let total = 0;
  for (const [u, mine] of byRecipient(live as Raised[], users)) {
    const { sent, failed } = await sendSmsToAll(u.phone ? [u.phone] : [], escalationText(mine));
    total += sent;
    for (const x of mine as (Raised & { id: string })[]) if (sent) done.set(x.id, "sent"); else if (failed && !done.has(x.id)) done.set(x.id, "failed");
  }
  // وصل لأحدهم => لا يُعاد (وإلا تكرر عند من وصله)
  for (const s of ["sent", "failed", "none"] as const) await db.query(`update ticket_escalations set sms_status = $2 where id = any($1::uuid[])`, [rows.filter((r) => (done.get(r.id) ?? "none") === s).map((r) => r.id), s]);
  return total;
}

/** المهمة الدورية: كل منشأة نشطة في سياقها (الموقوفة تُتخطى). تعذّر منشأة لا يوقف غيرها */
export async function runEscalationJob(now = Date.now()): Promise<{ tenantId: string; escalated: number; sms: number; error?: string }[]> {
  const out = await forEachTenant(async (tenantId) => {
    try { return { tenantId, escalated: await queueEscalations(now), sms: await deliverEscalationSms() }; }
    catch (e) { return { tenantId, escalated: 0, sms: 0, error: (e as Error).message }; }
  });
  return out.map((x) => x.result);
}
