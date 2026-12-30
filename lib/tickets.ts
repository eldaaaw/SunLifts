// البلاغات (أعطال العملاء): الحالات ومسارها — بلا اعتماد على الخادم، تُستخدم في الواجهة
export const TICKET_STATUSES = ["open", "visited", "processed", "awaiting_quote", "resolved"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_LABEL: Record<TicketStatus, string> = {
  open: "بلاغ مفتوح",
  visited: "تمت زيارة الموقع",
  processed: "تمت معالجة المشكلة",
  awaiting_quote: "في انتظار إرسال عرض سعر",
  resolved: "تم حل المشكلة",
};

/** أعمدة لوحة البلاغات: كل عمود مرحلة من المسار (المعالجة تضم «تمت الزيارة» و«تمت المعالجة») */
export type TicketColumnKey = "open" | "progress" | "quote" | "done";
export const TICKET_COLUMNS: { key: TicketColumnKey; title: string; statuses: TicketStatus[]; target: TicketStatus; dot: string }[] = [
  { key: "open", title: "بلاغات مفتوحة", statuses: ["open"], target: "open", dot: "bg-red-500" },
  { key: "progress", title: "قيد المعالجة / تمت الزيارة", statuses: ["visited", "processed"], target: "visited", dot: "bg-blue-500" },
  { key: "quote", title: "بانتظار عرض سعر", statuses: ["awaiting_quote"], target: "awaiting_quote", dot: "bg-orange-500" },
  { key: "done", title: "مكتملة", statuses: ["resolved"], target: "resolved", dot: "bg-green-500" },
];
export const columnOf = (status: TicketStatus) => TICKET_COLUMNS.find((c) => c.statuses.includes(status))!;

/**
 * نقل بلاغ إلى مرحلة: يُسجَّل وقتها، وتُمحى أوقات المراحل التالية لها إن رجع للخلف.
 * الوصول إلى «تم حل المشكلة» يضبط completedAt؛ والخروج منه إعادة فتح تزيد reopenCount وتمحو completedAt.
 */
export function moveTicket(t: Ticket, to: TicketStatus, at: string): Ticket {
  const idx = TICKET_STATUSES.indexOf(to);
  const history = Object.fromEntries(Object.entries(t.history).filter(([k]) => TICKET_STATUSES.indexOf(k as TicketStatus) < idx)) as Ticket["history"];
  const reopened = t.status === "resolved" && to !== "resolved";
  return {
    ...t, status: to, history: { ...history, [to]: at },
    completedAt: to === "resolved" ? at : undefined,
    reopenCount: t.reopenCount + (reopened ? 1 : 0),
    ...dispatchTimes(t, to, at, reopened),
  };
}

/**
 * أوقات التوزيع عند تغيير المرحلة: العمل على البلاغ استلام له، و«تمت زيارة الموقع» وصول، والرجوع إلى «مفتوح» يمحو الوصول وحده.
 * إعادة الفتح بعد الإغلاق دورة جديدة بمهلة من أولها. وانتظار رد العميل على عرض السعر لا يُحسب من المهلة إن عاد البلاغ للعمل.
 */
function dispatchTimes(t: Ticket, to: TicketStatus, at: string, reopened: boolean): Pick<Ticket, "acknowledgedAt" | "arrivedAt" | "slaStartedAt"> {
  const ack = reopened ? null : t.acknowledgedAt, arrived = reopened ? null : t.arrivedAt;
  const waited = t.status === "awaiting_quote" && to !== "resolved" && t.history.awaiting_quote ? Math.max(0, Date.parse(at) - Date.parse(t.history.awaiting_quote)) : 0;
  return {
    acknowledgedAt: to === "open" ? ack : ack ?? at,
    arrivedAt: to === "open" ? null : arrived ?? (to === "visited" ? at : null),
    slaStartedAt: reopened ? at : waited ? new Date(Date.parse(t.slaStartedAt) + waited).toISOString() : t.slaStartedAt,
  };
}

/** الأرشفة التلقائية: المكتمل يُؤرشف بعد مرور 72 ساعة على إغلاقه */
export const ARCHIVE_AFTER_MS = 72 * 60 * 60 * 1000;
export const isArchived = (t: Ticket, now: number) =>
  t.status === "resolved" && !!t.completedAt && now - Date.parse(t.completedAt) >= ARCHIVE_AFTER_MS;

/** «أُعيد فتحه: مرة واحدة / مرتين / 3 مرات» */
export const reopenLabel = (n: number) =>
  `أُعيد فتحه: ${n === 1 ? "مرة واحدة" : n === 2 ? "مرتين" : n <= 10 ? `${n} مرات` : `${n} مرة`}`;

export const TICKET_PRIORITIES = ["normal", "high", "critical"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export const PRIORITY_LABEL: Record<TicketPriority, string> = { normal: "عادي", high: "هام", critical: "حرج جداً" };
export const PRIORITY_HINT: Record<TicketPriority, string> = { normal: "المصعد يعمل", high: "المصعد متوقف", critical: "شخص محتجز" };

/** مستلم بلاغ مؤهّل: مستخدم نشط دوره يتابع البلاغات (tickets.view) أو مدير (receiverOptions في lib/tickets-db.ts) */
export type TicketReceiver = { id: string; name: string };
/** المستلم الافتراضي في نموذج البلاغ: المستخدم الحالي إن كان مؤهّلاً، وإلا أول المؤهّلين */
export const defaultReceiverId = (receivers: TicketReceiver[], meId: string) =>
  receivers.some((r) => r.id === meId) ? meId : receivers[0]?.id ?? "";

/** عميل ومصاعده المسجلة (من عقوده الفعّالة) لنموذج البلاغ */
/** مصعد في نموذج البلاغ: مسجّل (elevatorId من «المباني والمصاعد») أو مشتق من عقد فعّال؛ وعقده إن عُرف */
export type TicketElevator = { id: string; label: string; elevatorId?: string; contractRootId?: string };
export type TicketClient = { id: string; name: string; phone: string; elevators: TicketElevator[] };

export type Ticket = {
  id: string;
  number: number;
  createdAt: string;          // ISO
  client: string;
  location: string;
  description: string;
  priority: TicketPriority;
  /** اسم المستلم: اسم المستخدم المرتبط الحالي، وإلا لقطة الاسم المحفوظة وقت التسجيل (البلاغات القديمة والمستخدم المحذوف) */
  receiver: string;
  receiverUserId: string | null;
  reporterPhone: string;
  status: TicketStatus;
  /** وقت إغلاق البلاغ (الوصول إلى «تم حل المشكلة»)؛ يُمحى عند إعادة فتحه */
  completedAt?: string;
  /** عدد مرات إعادة فتحه بعد إغلاقه */
  reopenCount: number;
  /** وقت الوصول لكل مرحلة؛ غياب مرحلة سابقة للحالية = تم تخطيها (البلاغ لم يحتج عرض سعر) */
  history: Partial<Record<TicketStatus, string>>;
  /** التوزيع (ترحيل 012): استلام البلاغ، والوصول للموقع، وبداية احتساب المهلة، وأعلى مستوى تصعيد في دورة الفتح الحالية */
  acknowledgedAt: string | null;
  arrivedAt: string | null;
  slaStartedAt: string;
  escalation: 0 | 1 | 2 | 3;
  /** التكليف: فريق داخلي و/أو متعاون خارجي، وسبب الاستعانة بالمتعاون (إلزامي معه) */
  assignment: TicketAssignment | null;
  /** التتبع: المصعد المسجّل، والعقد (من المصعد)، وعرض السعر الصادر من البلاغ */
  elevatorId: string | null;
  contract: { rootId: string; docId: string; serial: string | null } | null;
  quote: { rootId: string; docId: string; serial: string | null } | null;
};
export type TicketAssignment = { teamId: string | null; teamName: string; freelancerId: string | null; freelancerName: string; reason: string; at: string };
/** أعضاء التكليف: الفرق الداخلية والمتعاونون (من «الجهات الخارجية») */
export type AssignOption = { id: string; name: string };

export type StepState = "done" | "current" | "skipped" | "upcoming";
export function stepState(t: Ticket, step: TicketStatus): StepState {
  const at = TICKET_STATUSES.indexOf(step), cur = TICKET_STATUSES.indexOf(t.status);
  if (at === cur) return t.status === "resolved" ? "done" : "current";
  if (at > cur) return "upcoming";
  return t.history[step] ? "done" : "skipped";
}

export type TicketAction = { label: string; to: TicketStatus; primary?: boolean };
/** الإجراءات المتاحة من كل حالة (عرض السعر مرحلة اختيارية بعد المعالجة) */
export const TICKET_ACTIONS: Record<TicketStatus, TicketAction[]> = {
  open: [{ label: "تسجيل زيارة", to: "visited", primary: true }],
  visited: [{ label: "تسجيل المعالجة", to: "processed", primary: true }],
  processed: [{ label: "إغلاق البلاغ", to: "resolved", primary: true }, { label: "يحتاج عرض سعر", to: "awaiting_quote" }],
  awaiting_quote: [{ label: "إغلاق البلاغ", to: "resolved", primary: true }],
  // إعادة الفتح تعيده إلى أول عمود وتزيد عدّاده (moveTicket)
  resolved: [{ label: "إعادة فتح البلاغ", to: "open" }],
};
