import { EventEmitter } from "node:events";

/**
 * أوامر شاشة المكتب الفورية («تحديث الشاشة الآن»): ناقل أحداث في ذاكرة العملية (خادم واحد، كقفل المحاولات في lib/auth.ts).
 *  - الشاشات المتصلة تستقبل الأمر فوراً عبر /api/tv/events (Server-Sent Events).
 *  - وقت آخر أمر يُرسَل أيضاً مع بيانات الشاشة الدورية (/api/tv/board)، فالشاشة التي كانت تعيد الاتصال لحظة الأمر تتحدث في دورتها التالية.
 *  - يضيع الوقت المحفوظ مع إعادة تشغيل الخادم، ولا ضرر: الشاشات تعيد تحميلها بنفسها بعد التحديثات.
 */
type Bus = { emitter: EventEmitter; lastRefresh: number };
const g = globalThis as unknown as { __tvBus?: Bus };
const bus: Bus = (g.__tvBus ??= { emitter: new EventEmitter().setMaxListeners(100), lastRefresh: 0 });

export type TvRefresh = { timestamp: number };

/** يرسل أمر التحديث لكل الشاشات المتصلة؛ يعيد عددها الآن */
export function requestTvRefresh(): { timestamp: number; connected: number } {
  bus.lastRefresh = Date.now();
  bus.emitter.emit("force-refresh", { timestamp: bus.lastRefresh } satisfies TvRefresh);
  return { timestamp: bus.lastRefresh, connected: bus.emitter.listenerCount("force-refresh") };
}

export function onTvRefresh(cb: (e: TvRefresh) => void): () => void {
  bus.emitter.on("force-refresh", cb);
  return () => { bus.emitter.off("force-refresh", cb); };
}

export const lastTvRefresh = () => bus.lastRefresh;
