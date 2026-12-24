"use client";
import { useEffect, useId, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import type { ChangeHandler } from "react-hook-form";
import { searchItems } from "@/lib/arabic-search";

/** ما يعيده register() في react-hook-form (أو لا شيء لحقل غير مسجّل) */
type Reg = { onChange?: ChangeHandler; onBlur?: ChangeHandler; [k: string]: unknown };

/**
 * حقل نص مع قائمة اقتراحات تحته أثناء الكتابة.
 *  - البحث متسامح مع الهمزات والتشكيل (lib/arabic-search).
 *  - الأسهم للتنقل، Enter للاختيار، Esc للإغلاق، والنقر للاختيار.
 *  - autoFirst: يُحدَّد أول اقتراح تلقائياً فيكفي Enter (للحقول المفردة). بدونه لا يلتقط Enter إلا بعد التنقل بالأسهم،
 *    فيبقى Enter سطراً جديداً في الحقول متعددة الأسطر.
 * يلفّ أي حقل: children يستلم bind(register(...)) ويعيد الحقل بخصائص مدموجة مع react-hook-form.
 */
export function Suggest<T>({ items, query, texts, onPick, renderItem, keyOf, children, autoFirst = false, limit = 8, exact, browse = false, append }: {
  items: T[]; query: string; texts: (t: T) => string[]; onPick: (t: T) => void; renderItem: (t: T) => ReactNode; keyOf: (t: T) => string;
  children: (bind: (reg?: Reg) => Record<string, unknown>) => ReactNode; autoFirst?: boolean; limit?: number;
  /** نص الاقتراح الذي إن طابق ما كُتب تماماً فلا داعي لإظهاره (اختير سابقاً) */
  exact?: (t: T) => string;
  /** قائمة منسدلة قابلة للتصفح: تُفتح عند التركيز، وبلا كتابة تعرض كل العناصر */
  browse?: boolean;
  /** عنصر يُلحق آخر القائمة دائماً (مثل «＋ إضافة …»)، أو null */
  append?: T | null;
}) {
  const uid = useId();
  const listId = `sg-${uid}`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(autoFirst ? 0 : -1);
  const listRef = useRef<HTMLUListElement>(null);

  let found = !open ? [] : browse && !query.trim() ? items.slice(0, 200) : searchItems(items, query, texts, browse ? 200 : limit);
  if (exact) found = found.filter((t) => exact(t).trim() !== query.trim());
  if (open && append) found = [...found, append];
  const show = open && found.length > 0;

  useEffect(() => {
    if (!show || active < 0) return;
    (listRef.current?.children[active] as HTMLElement | undefined)?.scrollIntoView?.({ block: "nearest" });
  }, [active, show]);

  function pick(t: T) { onPick(t); setOpen(false); setActive(autoFirst ? 0 : -1); }

  const bind = (reg: Reg = {}) => ({
    ...reg,
    role: "combobox",
    "aria-expanded": show,
    "aria-autocomplete": "list",
    "aria-controls": listId,
    "aria-activedescendant": show && active >= 0 ? `${listId}-${active}` : undefined,
    autoComplete: "off",
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { reg.onChange?.(e); setOpen(true); setActive(autoFirst ? 0 : -1); },
    // الحقول العادية لا تُفتح عند التركيز وحده (فقط عند الكتابة)؛ القائمة القابلة للتصفح تُفتح
    onFocus: () => { if (browse) { setOpen(true); setActive(autoFirst ? 0 : -1); } },
    onClick: () => { if (browse && !open) setOpen(true); },
    onBlur: (e: FocusEvent) => { reg.onBlur?.(e); setOpen(false); },
    onKeyDown: (e: KeyboardEvent) => {
      if (!show) return;
      if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % found.length); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a <= 0 ? found.length - 1 : a - 1)); }
      else if (e.key === "Enter" && active >= 0 && found[active]) { e.preventDefault(); pick(found[active]); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    },
  });

  return (
    <div className="relative">
      {children(bind)}
      {show && (
        <ul id={listId} ref={listRef} role="listbox"
          // mousedown لا يسحب التركيز من الحقل، فيصل النقر قبل أن تُغلق القائمة
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-md border bg-popover text-sm elevated-surface">
          {found.map((t, i) => (
            <li key={keyOf(t)} id={`${listId}-${i}`} role="option" aria-selected={i === active}
              onMouseEnter={() => setActive(i)} onClick={() => pick(t)}
              className={`cursor-pointer border-b px-3 py-2 last:border-b-0 ${i === active ? "bg-accent" : ""}`}>
              {renderItem(t)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
