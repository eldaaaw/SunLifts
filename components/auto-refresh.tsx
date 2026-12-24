"use client";
import { useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * تحديث حي للصفحة: router.refresh() يعيد بيانات مكوّنات الخادم بصمت (بلا إعادة تحميل ولا وميض،
 * وتبقى حالة المكوّنات والنوافذ المفتوحة كما هي).
 *  - لا يبدأ تحديث قبل انتهاء السابق، فلا تتراكم الطلبات إن أبطأ الخادم.
 *  - يتوقف والتبويب مخفي، ويحدّث فوراً عند العودة إليه.
 */
export function AutoRefresh({ interval = 1000 }: { interval?: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const busy = useRef(false);
  useEffect(() => { busy.current = pending; }, [pending]);

  useEffect(() => {
    const refresh = () => {
      if (busy.current || document.hidden) return;
      startTransition(() => router.refresh());
    };
    // كل تحديث يقرأ العقد وزياراته وعمولته من قاعدة البيانات: إن ارتفع الحمل عليها فارفع 1000 إلى 5000 (5 ثوانٍ) أو 10000 (10 ثوانٍ)
    const intervalId = setInterval(refresh, interval);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(intervalId); document.removeEventListener("visibilitychange", refresh); };
  }, [router, interval]);

  return null;
}
