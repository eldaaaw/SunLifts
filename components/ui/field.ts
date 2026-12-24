// حقول النماذج بأسلوب Apple: خلفية صلبة، حدود خافتة، زوايا ناعمة، وهالة تركيز هادئة.
// text-base (16px) يمنع تكبير Safari التلقائي عند التركيز على الجوال.
const fieldBase =
  "w-full min-h-11 rounded-xl border border-border/50 bg-white px-3.5 text-base outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground/70 focus-visible:ring-2 disabled:cursor-not-allowed disabled:bg-black/[0.03] disabled:text-muted-foreground aria-invalid:border-destructive/60 aria-invalid:ring-2 aria-invalid:ring-destructive/15"
export const fieldClassName = `${fieldBase} focus-visible:border-primary/50 focus-visible:ring-primary/30`
/** حقل محايد (تأكيد الهوية): هالة تركيز بلون النص بلا أزرق */
export const neutralFieldClassName = `${fieldBase} focus-visible:border-slate-900 focus-visible:ring-slate-900/15`
/** حقل إجراء خطِر (مثل الرقم السري لتأكيد الحظر): هالة تركيز حمراء */
export const dangerFieldClassName = `${fieldBase} focus-visible:border-red-500/60 focus-visible:ring-red-500/50`
