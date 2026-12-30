/**
 * إرسال الرسائل للمستخدمين (رموز التحقق) عبر واجهة واحدة، والمزوّد يُختار بـ NOTIFY_DRIVER (Phase 4B.5):
 *  - بلا قيمة: لا قناة. استعادة كلمة المرور وتوثيق الجوال غير متاحين (الصفحة توجّه إلى مدير المنشأة).
 *  - log: للتطوير فقط. يكتب الرسالة في سجل الخادم ويحفظ آخرها في الذاكرة (devOutbox) للاختبارات. مرفوض في الإنتاج:
 *    رمز التحقق في السجل كأنه مرسَل علناً.
 * مزوّد SMS سعودي (Unifonic أو Taqnyat أو Msegat، واجهات HTTP بلا مكتبة جديدة) يُضاف هنا لاحقاً بعد تسجيل اسم المرسل.
 */
export type SmsMessage = { to: string; text: string };
export interface Notifier { readonly name: string; sendSms(m: SmsMessage): Promise<void> }

const g = globalThis as unknown as { __devOutbox?: (SmsMessage & { at: number })[]; __notifyWarned?: boolean };
const outbox = (g.__devOutbox ??= []);
const mask = (phone: string) => phone.replace(/^(\d{3})\d+(\d{2})$/, "$1*****$2");

const logDriver: Notifier = {
  name: "log",
  async sendSms(m) {
    outbox.push({ ...m, at: Date.now() });
    if (outbox.length > 50) outbox.splice(0, outbox.length - 50);
    if (process.env.NOTIFY_LOG_QUIET !== "true") console.info(`[notify:log] sms to ${mask(m.to)}: ${m.text}`);
  },
};

/** القناة المضبوطة، أو null إن لم تُضبط (أو ضُبطت log في الإنتاج) */
export function notifier(): Notifier | null {
  const driver = (process.env.NOTIFY_DRIVER ?? "").trim();
  if (!driver) return null;
  if (driver === "log") {
    if (process.env.NODE_ENV === "production") {
      if (!g.__notifyWarned) { g.__notifyWarned = true; console.error("NOTIFY_DRIVER=log is refused in production (verification codes would be written to the log)"); }
      return null;
    }
    return logDriver;
  }
  if (!g.__notifyWarned) { g.__notifyWarned = true; console.error(`NOTIFY_DRIVER=${driver} is not a known driver`); }
  return null;
}
export const messagingAvailable = () => notifier() !== null;

/** يرسل نصاً واحداً لعدة أرقام: كل رقم مرة واحدة، وتعذّر رقم لا يوقف غيره. منع تكرار الحدث نفسه على المستدعي (يحجزه قبل الإرسال) */
export async function sendSmsToAll(phones: readonly string[], text: string): Promise<{ sent: number; failed: number }> {
  const n = notifier(), out = { sent: 0, failed: 0 };
  if (!n) return out;
  for (const to of new Set(phones.map((p) => p.trim()).filter(Boolean))) {
    try { await n.sendSms({ to, text }); out.sent++; }
    catch (e) { out.failed++; console.error(`[notify] sms to ${mask(to)} failed:`, (e as Error).message); }
  }
  return out;
}

/** رسائل مشغّل log الأخيرة (التطوير والاختبارات فقط) */
export const devOutbox = (): readonly (SmsMessage & { at: number })[] => outbox;
