"use client";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

const PAGE_PX = (210 * 96) / 25.4; // عرض ورقة A4 بالبكسل (793.7)

/**
 * يُلائم الوثيقة (صفحات A4 بعرض ثابت) مع عرض الشاشة: تُصغَّر على الجوال والنوافذ الضيقة فتظهر الصفحة كاملة
 * بدل أن تُقصّ، وتُكبَّر قليلاً على الشاشات الواسعة. التقسيم إلى صفحات لا يتأثر (ما يُقاس يُصحَّح بمعامل التحويل).
 * للشاشة فقط؛ صفحة الطباعة /print لا تستخدمه.
 */
export function FitToWidth({ children, max = 1.3, min = 0.3 }: { children: ReactNode; max?: number; min?: number }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ s: 1, h: 0 });

  useLayoutEffect(() => {
    const o = outer.current!, i = inner.current!;
    const update = () => {
      const s = Math.min(max, Math.max(min, o.clientWidth / PAGE_PX));
      const h = i.offsetHeight * s;                       // offsetHeight = الارتفاع قبل التصغير
      setView((v) => (Math.abs(v.s - s) < 0.001 && Math.abs(v.h - h) < 1 ? v : { s, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(o); ro.observe(i);
    return () => ro.disconnect();
  }, [max, min]);

  // الإطار الخارجي LTR ليكون التمركز بالنسبة المئوية صحيحاً؛ والوثيقة نفسها RTL داخلياً
  return (
    <div ref={outer} data-fit-outer style={{ direction: "ltr", position: "relative", width: "100%", height: view.h || undefined, overflow: "hidden" }}>
      <div ref={inner} data-fit-inner data-scale={view.s.toFixed(3)}
        style={{ position: "absolute", top: 0, left: "50%", width: PAGE_PX, transformOrigin: "top center", transform: `translateX(-50%) scale(${view.s})` }}>
        {children}
      </div>
    </div>
  );
}
