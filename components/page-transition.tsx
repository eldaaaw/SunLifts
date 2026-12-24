"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";

/**
 * دخول الصفحة بأسلوب Apple: ظهور سريع ناعم مع صعود 8px. يلفّ محتوى الصفحة وحده داخل AppShell
 * (لا الشريط العلوي الثابت ولا شريط الجوال، فيبقيان ثابتين كشريط التنقل في iOS؛ والتحريك على أصلهما
 * كان سيجعلهما يتحركان مع الصفحة). يُعاد مع كل تغيّر في المسار (لا في معاملات البحث كالتصفية)،
 * ولا يُحرَّك أول تحميل حتى لا تبدأ الصفحة مخفية قبل تحميل JavaScript. «تقليل الحركة»: تلاشٍ فقط.
 */
// هل اكتمل أول تحميل للتطبيق في هذا التبويب؟ مستوى الوحدة لا الحالة: الموجّه يعيد تركيب الصفحة كلها
// (ومعها AppShell وهذا المكوّن) عند كل تنقّل، والمتغير يبقى حتى إعادة تحميل الصفحة فعلياً
let hydrated = false;

export function PageTransition({ children, className }: { children: ReactNode; className?: string }) {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  // أول تحميل يظهر فوراً (يطابق HTML الخادم)؛ كل صفحة بعده تدخل بالحركة
  const initial = !hydrated ? false : reduce ? { opacity: 0 } : { opacity: 0, y: 8 };
  useEffect(() => { hydrated = true; }, []);
  return (
    <motion.div key={pathname} className={className} initial={initial} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0.2 : 0.35, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  );
}
