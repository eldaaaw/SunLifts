import { randomInt, timingSafeEqual } from "node:crypto";
import { pool } from "./db";
import { LIVE_VISIT } from "./visits";
import { openTickets } from "./tickets-db";
import { TICKET_LABEL } from "./tickets";
import { INSPECTION_LABEL, type InspectionStatus } from "./inspection-types";
import { upcomingSupports } from "./civil-defense";
import { hijriLabel } from "./support-shift";

/**
 * شاشة المكتب (لوحة جدارية بلا دخول): الرابط يحمل رمزاً سرياً قصيراً (?k=X8B9A2KP) بدل الجلسة، فلا يراها إلا من أُعطي الرابط.
 * الرمز في app_settings ويُنشأ عند أول نسخ من صفحة الإدارة؛ «رابط جديد» يبدّله فيتوقف الرابط القديم فوراً.
 * البيانات المعروضة تشغيلية فقط (لا أرقام مالية ولا أسماء مناديب).
 */
const KEY = "tv_board_token";

// 8 خانات من 31 حرفاً ورقماً لا يلتبس بعضها ببعض على شاشة التلفاز (بلا 0/O ولا 1/I/L): نحو 850 مليار احتمال،
// فالتخمين بألف محاولة في الثانية يحتاج في المتوسط أكثر من 13 سنة. الحروف الصغيرة والمسافات والشرطات تُقبل عند الكتابة باليد
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const TV_CODE_LENGTH = 8;
const CODE = new RegExp(`^[${ALPHABET}]{${TV_CODE_LENGTH}}$`);
const newCode = () => Array.from({ length: TV_CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
export const normalizeTvCode = (k: string | null | undefined) => (k ?? "").toUpperCase().replace(/[\s-]/g, "");

/** الرمز الحالي. المفتاح الطويل القديم (قبل الرموز القصيرة) لا يُعد صالحاً، ويُستبدل به رمز قصير عند أول نسخ */
export async function tvToken(create = false): Promise<string | null> {
  const t = (await pool.query(`select value #>> '{}' as t from app_settings where key = $1`, [KEY])).rows[0]?.t as string | undefined;
  if (t && CODE.test(t)) return t;
  if (!create) return null;
  // where: طلبان متزامنان يحصلان على الرمز نفسه (الثاني لا يبدّل رمزاً قصيراً كتبه الأول)
  const r = await pool.query(
    `insert into app_settings (key, value) values ($1, to_jsonb($2::text))
     on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now() where app_settings.value #>> '{}' !~ $3
     returning value #>> '{}' as t`, [KEY, newCode(), CODE.source]);
  return r.rows[0]?.t ?? tvToken();
}

export async function rotateTvToken(): Promise<string> {
  return (await pool.query(
    `insert into app_settings (key, value) values ($1, to_jsonb($2::text)) on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now() returning value #>> '{}' as t`,
    [KEY, newCode()])).rows[0].t;
}

/**
 * يتحقق من الرمز. الخاطئ يتأخر رده قليلاً فيبطؤ التخمين. لا قفل لكل عنوان: التطبيق منشور مباشرة على المنفذ 3000،
 * فعنوان المرسل في الترويسات (x-forwarded-for) يُزوَّر، والقفل به كان سيسمح بقفل شاشة التلفاز نفسها عمداً.
 */
const WRONG_DELAY_MS = 750;
export async function tvCodeValid(raw: string | undefined | null): Promise<boolean> {
  const t = await tvToken(), k = normalizeTvCode(raw);
  if (t && k.length === t.length && timingSafeEqual(Buffer.from(t), Buffer.from(k))) return true;
  await new Promise((r) => setTimeout(r, WRONG_DELAY_MS));
  return false;
}

export type BoardKind = "ticket" | "support" | "visit" | "inspection" | "install";
export type BoardRow = { id: string; kind: BoardKind; site: string; area: string; status: string; tone: "danger" | "warning" | "info" | "success" | "muted"; urgent: boolean };
export type BoardData = {
  at: string;                                            // وقت جلب البيانات (ISO)
  tickets: { open: number; critical: number };
  visits: { today: number; done: number; overdue: number };
  inspections: { today: number; overdue: number };
  /** التركيبات الجارية (متابعة التنفيذ): عددها ومتوسط إنجازها وزيارات التركيب اليوم */
  installs: { active: number; avg: number; visitsToday: number };
  /** أقرب مساندة دفاع مدني مجدولة (بلا اسم المندوب) وعدد ما بعدها */
  supports: { next: { iso: string; center: string; label: string } | null; more: number };
  /**
   * تاريخ اليوم بالرياض منسّقاً على الخادم (Node يدعم تقويم أم القرى دائماً)، فلا يعتمد التلفاز على Intl في متصفحه
   * (متصفحات الشاشات الذكية قديمة غالباً). يتجدد مع كل جلب للبيانات (كل دقيقة)، فيتبدل بعد منتصف الليل خلال دقيقة
   */
  today: { iso: string; gregorian: string; hijri: string };
  rows: BoardRow[];
};

/** مناوبات الدفاع المدني من اليوم إلى 7 أيام قادمة (بلا اسم المندوب، كبقية اللوحة) */
const SUPPORT_DAYS_AHEAD = 7;
const dayDiff = (a: string, b: string) => (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
function supportRows(list: { id: string; iso: string; center: string }[], today: string): BoardRow[] {
  return list.filter((s) => dayDiff(s.iso, today) <= SUPPORT_DAYS_AHEAD).map((s) => {
    const d = dayDiff(s.iso, today);
    return {
      id: `s-${s.id}`, kind: "support", site: "مناوبة الدفاع المدني", area: s.center,
      status: d <= 0 ? "اليوم" : d === 1 ? "غداً" : d === 2 ? "بعد يومين" : `بعد ${d} أيام`,
      tone: d <= 0 ? "warning" : "info", urgent: false,
    };
  });
}

// الميلادي صراحةً: ar-SA وحدها تعني تقويم أم القرى والأرقام الهندية
const GREGORIAN = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Riyadh" });
const SUPPORT_DAY = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Riyadh" });
const atNoon = (iso: string) => new Date(`${iso}T12:00:00+03:00`);

/** «حي النرجس، الرياض — المصعد الرئيسي» => «حي النرجس، الرياض» */
const areaOf = (loc: string | null | undefined) => (loc ?? "").split(/\s+[—–-]\s+/)[0].trim();

export async function boardData(today: string): Promise<BoardData> {
  // الزيارات: اليوم (كل حالاتها) والمتأخرة هذا الشهر (ما زالت مجدولة وفات موعدها). المجدولة لعقد غير فعّال أو «معاملة فقط» لا تُعرض (كاللوحة)
  const visitsQ = pool.query(
    `select v.id, v.site_name, v.status, v.scheduled_date::text as day, d.project_location
       from monthly_visits v
       left join lateral (select project_location from documents where root_id = v.contract_root_id and status = 'confirmed' order by revision desc limit 1) d on true
      where (v.scheduled_date = $1::date or (v.status = 'scheduled' and v.scheduled_date < $1::date and v.scheduled_date >= date_trunc('month', $1::date)))
        and ${LIVE_VISIT}
      order by v.scheduled_date, v.site_name`, [today]);
  // المعاينات المجدولة لليوم أو الفائتة ولم تُنفذ بعد
  const inspQ = pool.query(
    `select id, status, coalesce(nullif(client->>'name', ''), 'عميل') as name, project_location,
            to_char(scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') as day
       from inspections
      where status = 'scheduled' and scheduled_at is not null and to_char(scheduled_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') <= $1
      order by scheduled_at`, [today]);
  // التركيبات الجارية: عرض معمَّد أو منفَّذ بدأ تنفيذه ولم يكتمل (متوسط بنوده القائمة أقل من 100)، بزيارة تركيبه اليوم إن وُجدت
  const installQ = pool.query(
    `select e.quote_root_id as id, cl.name as client, d.project_location, x.avg, x.failed,
            exists (select 1 from execution_visits v where v.quote_root_id = e.quote_root_id and v.visit_date = $1::date and v.status = 'scheduled') as visit_today
       from executions e
       join quote_tracking q on q.root_id = e.quote_root_id and q.status in ('approved', 'executed')
       join lateral (select round(avg(t.completion))::int as avg, count(*) filter (where t.status = 'failed')::int as failed, count(*)::int as n
                       from execution_tasks t where t.quote_root_id = e.quote_root_id and not t.orphaned) x on x.n > 0 and x.avg < 100
       join lateral (select project_location, client_id from documents where root_id = e.quote_root_id and status = 'confirmed' order by revision desc limit 1) d on true
       join clients cl on cl.id = d.client_id
      order by x.failed > 0 desc, x.avg`, [today]);
  const [visits, insp, supports, installs] = await Promise.all([visitsQ, inspQ, upcomingSupports(today), installQ]);

  // البلاغات ما زالت بيانات تجريبية (كصفحة البلاغات واللوحة) إلى أن تُربط بقاعدة البيانات
  const open = await openTickets();
  const rank = { critical: 0, high: 1, normal: 2 } as const;
  const ticketRows: BoardRow[] = [...open].sort((a, b) => rank[a.priority] - rank[b.priority] || b.createdAt.localeCompare(a.createdAt)).map((t) => ({
    id: `t-${t.id}`, kind: "ticket", site: t.client, area: areaOf(t.location), status: TICKET_LABEL[t.status],
    tone: t.priority === "critical" ? "danger" : t.status === "open" ? "warning" : "info", urgent: t.priority === "critical",
  }));

  const visitRows: BoardRow[] = visits.rows.map((v) => {
    const late = v.status === "scheduled" && v.day < today;
    const done = v.status === "completed_clear" || v.status === "completed_notes";
    return {
      id: `v-${v.id}`, kind: "visit", site: v.site_name, area: areaOf(v.project_location),
      status: late ? "متأخرة" : done ? (v.status === "completed_notes" ? "منجزة بملاحظات" : "منجزة") : v.status === "not_completed" ? "لم تُنجز" : "مجدولة اليوم",
      tone: late || v.status === "not_completed" ? "danger" : done ? "success" : "info", urgent: false,
    };
  });
  // «جاري العمل - 45%»؛ زيارة التركيب اليوم أو بند متعثر يتقدّمان النص
  const installRows: BoardRow[] = installs.rows.map((x) => ({
    id: `x-${x.id}`, kind: "install", site: x.client, area: areaOf(x.project_location),
    status: `${x.failed > 0 ? "بند متعثر" : x.visit_today ? "زيارة تركيب اليوم" : "جاري العمل"} - ${x.avg}%`,
    tone: x.failed > 0 ? "danger" : x.visit_today ? "warning" : "success", urgent: false,
  }));
  const inspRows: BoardRow[] = insp.rows.map((i) => ({
    id: `i-${i.id}`, kind: "inspection", site: i.name, area: areaOf(i.project_location),
    status: i.day < today ? "متأخرة" : INSPECTION_LABEL[i.status as InspectionStatus], tone: i.day < today ? "danger" : "warning", urgent: false,
  }));

  return {
    at: new Date().toISOString(),
    tickets: { open: open.length, critical: open.filter((t) => t.priority === "critical").length },
    visits: {
      today: visits.rows.filter((v) => v.day === today).length,
      done: visits.rows.filter((v) => v.day === today && (v.status === "completed_clear" || v.status === "completed_notes")).length,
      overdue: visitRows.filter((r) => r.status === "متأخرة").length,
    },
    inspections: { today: insp.rows.filter((i) => i.day === today).length, overdue: insp.rows.filter((i) => i.day < today).length },
    installs: {
      active: installs.rows.length,
      avg: installs.rows.length ? Math.round(installs.rows.reduce((s, x) => s + x.avg, 0) / installs.rows.length) : 0,
      visitsToday: installs.rows.filter((x) => x.visit_today).length,
    },
    supports: { next: supports[0] ? { iso: supports[0].iso, center: supports[0].center, label: `${SUPPORT_DAY.format(atNoon(supports[0].iso))} · ${hijriLabel(supports[0].iso).replace(/\s*\d{4}\s*هـ$/, "")}` } : null, more: Math.max(0, supports.length - 1) },
    today: { iso: today, gregorian: `${GREGORIAN.format(atNoon(today))} م`, hijri: hijriLabel(today) },
    // البلاغات أولاً (الحرجة في المقدمة)، ثم المساندة القريبة، ثم المتأخر والمتعثر، ثم عمل اليوم والتركيبات الجارية
    rows: [...ticketRows, ...supportRows(supports, today), ...[...visitRows, ...inspRows, ...installRows].sort((a, b) => Number(b.tone === "danger") - Number(a.tone === "danger"))],
  };
}
