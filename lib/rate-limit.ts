/**
 * حدّ طلبات في ذاكرة العملية بنافذة منزلقة، بعدد مفاتيح محدود (LRU): عند تجاوز maxKeys يُحذف الأقدم استعمالاً فقط،
 * لا كل المفاتيح (كان المسح الكامل يُسقط كل الحدود دفعة واحدة). لحماية الموارد لا للأمان (لكل نسخة من التطبيق حدّها).
 */
export class SlidingWindowLimiter {
  private hits = new Map<string, number[]>();
  constructor(private readonly opts: { limit: number; windowMs: number; maxKeys: number }) {}

  /** يسجّل طلباً للمفتاح. true = تجاوز الحد (limit طلباً في النافذة مسموحة، والتالي مرفوض) */
  hit(key: string, now = Date.now()): boolean {
    const { limit, windowMs, maxKeys } = this.opts;
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    list.push(now);
    this.hits.delete(key);                                   // يُنقل إلى آخر الترتيب (الأحدث استعمالاً)
    this.hits.set(key, list.length > limit + 1 ? list.slice(-(limit + 1)) : list);
    while (this.hits.size > maxKeys) this.hits.delete(this.hits.keys().next().value!);
    return list.length > limit;
  }
  get size() { return this.hits.size; }
}
