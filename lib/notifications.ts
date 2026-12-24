import { pool } from "./db";
import { can, type SessionUser } from "./permissions";
import { CD_REMIND_DAYS } from "./tracking-labels";
import { inspectionNoticeRows } from "./inspections";
import { countUnread, listUserNotifications, type UserNotification } from "./user-notifications";
import { countPendingTasks } from "./tasks";
import { notifyOverdueCustodies } from "./accounts";

export type NoticeKind = "unpaid" | "civil_defense" | "quote_sent" | "inspection";
export type Notice = {
  kind: NoticeKind; rootId: string; docId: string; serial: string | null; client: string; amount: number;
  ageDays: number;            // unpaid: منذ الإصدار | quote_sent: منذ الإرسال | civil_defense: منذ رفع المعاملة
  since: string;              // تاريخ البداية YYYY-MM-DD
  dueOn: string | null;       // الموعد (التذكير المجدول أو الدوري)
  cdRef: string;
  overdueDays: number;        // كم يوماً تأخر التأكيد (للدفاع المدني)
  note: string;
};
export type Notices = { active: Notice[]; scheduled: Notice[] };

const ymd = (v: unknown) => (v ? String(v).slice(0, 10) : "");
const dayDiff = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
const addDays = (s: string, n: number) => new Date(Date.parse(s) + n * 86400000).toISOString().slice(0, 10);
export const QUOTE_STALE_DAYS = 7;

/**
 * التنبيهات المحسوبة لحظياً من الحالات (لا جدول تنبيهات ولا مهام خلفية):
 *  - عقد معتمد غير ملغى لم يُسدَّد (من السجل المالي، contract_balances): لم يُسدَّد شيء، أو سُدِّد جزء بلا خطة دفعات
 *    (العقد بخطة دفعات ومسدَّد جزئياً يسير على خطته فلا يُنبَّه عنه). يظهر فوراً، أو في تاريخ التذكير إن حُدّد (وقبله يُعدّ «مجدولاً»).
 *    المبلغ = المتبقي شامل الضريبة.
 *  - عقد رُفعت معاملته في الدفاع المدني ولم يُسدَّد: يظهر كل 5 أيام من رفع المعاملة أو من آخر تأكيد (cd_ack_at).
 *  - عرض سعر معتمد حالته «تم إرساله» ولم يُعمَّد.
 *  - معاينة مجدولة موعدها اليوم أو غداً أو فات.
 * تُرشَّح حسب صلاحيات المستخدم.
 */
export async function getNotices(user: SessionUser, today: string): Promise<Notices> {
  const out: Notices = { active: [], scheduled: [] };

  if (can(user, "contracts.view")) {
    const { rows } = await pool.query(
      `select b.doc_id as id, b.root_id, b.serial_number, b.outstanding, c.name as client, r.issue_date,
              t.remind_on, t.cd_filed_at, t.cd_ref, t.cd_ack_at, t.payment_note
         from contract_balances b join documents r on r.id = b.root_id join clients c on c.id = b.client_id
         left join contract_tracking t on t.root_id = b.root_id
        where b.state <> 'cancelled'
          and (b.payment = 'unpaid' or (b.payment = 'partial' and coalesce(t.installments_total, 0) < 2))
        order by r.issue_date`);
    for (const r of rows) {
      const base = { rootId: r.root_id as string, docId: r.id as string, serial: r.serial_number as string | null, client: r.client as string, amount: Number(r.outstanding), cdRef: r.cd_ref ?? "", note: r.payment_note ?? "", overdueDays: 0 };
      if (r.cd_filed_at) {
        const filed = ymd(r.cd_filed_at), ack = ymd(r.cd_ack_at);
        const last = ack && ack > filed ? ack : filed;
        const due = addDays(last, CD_REMIND_DAYS);
        const n: Notice = { ...base, kind: "civil_defense", ageDays: dayDiff(today, filed), since: filed, dueOn: due, overdueDays: Math.max(0, dayDiff(today, due)) };
        (due <= today ? out.active : out.scheduled).push(n);
      } else {
        const remind = ymd(r.remind_on), issued = ymd(r.issue_date);
        const n: Notice = { ...base, kind: "unpaid", ageDays: dayDiff(today, issued), since: issued, dueOn: remind || null };
        (!remind || remind <= today ? out.active : out.scheduled).push(n);
      }
    }
  }

  if (can(user, "quotes.view")) {
    const { rows } = await pool.query(
      `select d.id, d.root_id, d.serial_number, d.total, c.name as client, q.status_changed_at, q.note
         from documents d join clients c on c.id = d.client_id join quote_tracking q on q.root_id = d.root_id
        where d.status = 'confirmed' and d.doc_type = 'quote' and q.status = 'sent'
        order by q.status_changed_at`);
    for (const r of rows) {
      const since = ymd(new Date(r.status_changed_at).toLocaleDateString("en-CA", { timeZone: "Asia/Riyadh" }));
      out.active.push({ kind: "quote_sent", rootId: r.root_id, docId: r.id, serial: r.serial_number, client: r.client, amount: Number(r.total),
        ageDays: dayDiff(today, since), since, dueOn: null, cdRef: "", overdueDays: 0, note: r.note ?? "" });
    }
  }
  // معاينات مجدولة: تنبيه اليوم وقبله بيوم، ومتأخرة إن فات موعدها دون تسجيل «تمت»
  if (can(user, "inspections.view")) {
    const tomorrow = addDays(today, 1);
    for (const r of await inspectionNoticeRows(today)) {
      const n: Notice = { kind: "inspection", rootId: r.id, docId: "", serial: r.serial, client: r.client ?? "", amount: 0,
        ageDays: 0, since: r.day, dueOn: r.day, cdRef: "", overdueDays: Math.max(0, dayDiff(today, r.day)),
        note: [`الساعة ${r.hm}`, r.project_location, r.inspector && `المعاين: ${r.inspector}`].filter(Boolean).join(" · ") };
      (r.day <= tomorrow ? out.active : out.scheduled).push(n);
    }
  }
  return out;
}

/** عدّاد الجرس: التنبيهات الحالية + الإشعارات الشخصية غير المقروءة + المهام المعلقة */
export async function countNotices(user: SessionUser, today: string): Promise<number> {
  return (await noticeSummary(user, today)).total;
}

export const NOTICE_GROUP_LABEL: Record<NoticeKind, string> = {
  civil_defense: "متابعة الدفاع المدني",
  inspection: "معاينات اليوم والقادمة والمتأخرة",
  unpaid: "عقود لم يتم سدادها",
  quote_sent: "عروض أُرسلت ولم تُعمَّد",
};
export type NoticeSummary = {
  /** شارة الجرس: كل ما في المنبثقة */
  total: number;
  pendingTasks: number;
  unread: UserNotification[];
  groups: { kind: NoticeKind; label: string; count: number }[];
};

/** ملخص منبثقة الإشعارات في الشريط العلوي (المهام المعلقة مثبتة أولاً) */
export async function noticeSummary(user: SessionUser, today: string): Promise<NoticeSummary> {
  // عهد فات موعد تصفيتها: إشعار مخزَّن مرة واحدة لكل عهدة (للمسؤولين وللشخص نفسه)، قبل عدّ غير المقروء
  await notifyOverdueCustodies(today).catch(() => {});
  const [notices, unreadCount, mine, pendingTasks] = await Promise.all([
    getNotices(user, today), countUnread(user.id), listUserNotifications(user.id),
    can(user, "tasks.view") ? countPendingTasks(user.id) : Promise.resolve(0),
  ]);
  const groups = (Object.keys(NOTICE_GROUP_LABEL) as NoticeKind[])
    .map((kind) => ({ kind, label: NOTICE_GROUP_LABEL[kind], count: notices.active.filter((n) => n.kind === kind).length }))
    .filter((g) => g.count > 0);
  return { total: notices.active.length + unreadCount + pendingTasks, pendingTasks, unread: mine.filter((n) => !n.read).slice(0, 5), groups };
}
