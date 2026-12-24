/** تواريخ مساندة الدفاع المدني (المواعيد نفسها في قاعدة البيانات: lib/civil-defense.ts). التواريخ بتقويم أم القرى، توقيت الرياض. */

const HIJRI_MONTHS = ["", "محرم", "صفر", "ربيع الأول", "ربيع الآخر", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوال", "ذو القعدة", "ذو الحجة"];

function parts(iso: string, calendar: string) {
  return new Intl.DateTimeFormat(calendar, {
    timeZone: "Asia/Riyadh", day: "numeric", month: "numeric", year: "numeric",
  }).formatToParts(new Date(`${iso}T12:00:00+03:00`));
}

export function hijriLabel(iso: string) {
  const get = (t: string) => parts(iso, "en-u-ca-islamic-umalqura-nu-latn").find((p) => p.type === t)?.value ?? "";
  return `${Number(get("day"))} ${HIJRI_MONTHS[Number(get("month"))]} ${get("year")} هـ`;
}

export function gregorianLabel(iso: string) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date(`${iso}T12:00:00+03:00`));
}

/** الأيام الكاملة المتبقية حتى 9:00 صباحاً من يوم المناوبة. */
export function supportDaysLeft(iso: string, now = Date.now()) {
  const ms = new Date(`${iso}T09:00:00+03:00`).getTime() - now;
  return Math.max(0, Math.floor(ms / 86_400_000));
}

const arCount = (n: number, one: string, two: string, few: string, many: string) =>
  n === 1 ? one : n === 2 ? two : n >= 3 && n <= 10 ? `${n} ${few}` : `${n} ${many}`;

export function supportDayPhrase(days: number) {
  return arCount(days, "يوم", "يومان", "أيام", "يوماً");
}

export function countdownLabel(iso: string, now: number) {
  const ms = new Date(`${iso}T09:00:00+03:00`).getTime() - now;
  if (ms <= 0) return "المناوبة جارية أو انتهت";
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  return `متبقي ${supportDayPhrase(days)} و ${arCount(hours, "ساعة", "ساعتان", "ساعات", "ساعة")}`;
}
