import { EventEmitter } from "node:events";

/**
 * أوامر شاشة المكتب الفورية («تحديث الشاشة الآن»): ناقل أحداث في ذاكرة العملية، مفصول لكل مستأجر
 * (أمر منشأة لا يصل إلى شاشات منشأة أخرى).
 *  - الشاشات المتصلة تستقبل الأمر فوراً عبر /api/tv/events (Server-Sent Events).
 *  - وقت آخر أمر يُرسَل أيضاً مع بيانات الشاشة الدورية (/api/tv/board)، فالشاشة التي كانت تعيد الاتصال لحظة الأمر تتحدث في دورتها التالية.
 *  - يضيع الوقت المحفوظ مع إعادة تشغيل الخادم، ولا ضرر: الشاشات تعيد تحميلها بنفسها بعد التحديثات.
 */
type Bus = { emitter: EventEmitter; lastRefresh: Map<string, number> };
const g = globalThis as unknown as { __tvBus?: Bus };
const bus: Bus = (g.__tvBus ??= { emitter: new EventEmitter().setMaxListeners(1000), lastRefresh: new Map() });
const channel = (tenantId: string) => `force-refresh:${tenantId}`;

export type TvRefresh = { timestamp: number };

/** يرسل أمر التحديث لشاشات المستأجر المتصلة؛ يعيد عددها الآن */
export function requestTvRefresh(tenantId: string): { timestamp: number; connected: number } {
  const timestamp = Date.now();
  bus.lastRefresh.set(tenantId, timestamp);
  bus.emitter.emit(channel(tenantId), { timestamp } satisfies TvRefresh);
  return { timestamp, connected: bus.emitter.listenerCount(channel(tenantId)) };
}

export function onTvRefresh(tenantId: string, cb: (e: TvRefresh) => void): () => void {
  bus.emitter.on(channel(tenantId), cb);
  return () => { bus.emitter.off(channel(tenantId), cb); };
}

export const lastTvRefresh = (tenantId: string) => bus.lastRefresh.get(tenantId) ?? 0;
