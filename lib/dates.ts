// 2026-09-10 => 2026/09/10  (صيغة التاريخ في العقد)
export const slashDate = (d?: string) => (d ? d.replaceAll("-", "/") : "");

/** التاريخ الهجري (أم القرى) بصيغة DD/MM/YYYY كما في عرض السعر: 15/04/1448 */
export function hijriDate(d?: string): string {
  if (!d) return "";
  const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
    timeZone: "Asia/Riyadh", day: "2-digit", month: "2-digit", year: "numeric",
  }).formatToParts(new Date(`${d}T12:00:00Z`));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")}`;
}

/** يقبل نصاً "2026-09-10" (pg) أو Date ويعيد "2026-09-10" */
export function toDateStr(d: unknown): string {
  if (!d) return "";
  if (typeof d === "string") return d.slice(0, 10);
  return (d as Date).toISOString().slice(0, 10);
}

/** تاريخ اليوم بتوقيت الرياض بصيغة 2026-09-10 */
export const todayRiyadh = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());

/** التاريخ والوقت الآن بتوقيت الرياض: { today: YYYY-MM-DD, time: HH:MM } (يعمل في الخادم والمتصفح) */
export function nowRiyadh(d = new Date()): { today: string; time: string } {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { today: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
}

/** التاريخ الهجري بصيغة YYYY-MM-DD (أم القرى) كما في المرفقات */
export function hijriIso(d?: string): string {
  if (!d) return "";
  const parts = new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", {
    timeZone: "Asia/Riyadh", day: "2-digit", month: "2-digit", year: "numeric",
  }).formatToParts(new Date(`${d}T12:00:00Z`));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** "الأربعاء 2026/10/07": اليوم + التاريخ لحقل «انه في يوم» في العقد */
export function agreementDayLabel(d?: string): string {
  if (!d) return "";
  const day = new Intl.DateTimeFormat("ar", { weekday: "long", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
  return `${day} ${slashDate(d)}`;
}

/** الآن بتوقيت الرياض بصيغة حقل datetime-local: YYYY-MM-DDTHH:mm */
export function nowRiyadhLocal(d = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(d).map((x) => [x.type, x.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** تحية حسب الوقت بتوقيت الرياض: «صباح الخير» من 5 فجراً إلى ما قبل 12 ظهراً، و«مساء الخير» فيما عدا ذلك */
export function timeGreeting(d = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", hour: "2-digit", hourCycle: "h23" }).format(d));
  return hour >= 5 && hour < 12 ? "صباح الخير" : "مساء الخير";
}

/* ---------- «آخر نشاط»: نسبي خلال أسبوع ثم تاريخ (بتوقيت الرياض) ---------- */
const ACT_TZ = "Asia/Riyadh";
const dayOf = new Intl.DateTimeFormat("en-CA", { timeZone: ACT_TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const sameYear = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { timeZone: ACT_TZ, day: "numeric", month: "long" });
const otherYear = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { timeZone: ACT_TZ, day: "numeric", month: "long", year: "numeric" });
const full = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { timeZone: ACT_TZ, dateStyle: "full", timeStyle: "short" });

/** «اليوم»، «أمس»، «قبل 3 أيام» خلال أسبوع، ثم التاريخ (بلا سنة إن كانت السنة الحالية) */
export function activityLabel(iso: string, today: string): { label: string; title: string } {
  const d = new Date(iso);
  const day = dayOf.format(d);
  const diff = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  const label = diff <= 0 ? "اليوم" : diff === 1 ? "أمس" : diff === 2 ? "قبل يومين" : diff <= 6 ? `قبل ${diff} أيام` : (day.slice(0, 4) === today.slice(0, 4) ? sameYear : otherYear).format(d);
  return { label, title: full.format(d) };
}
