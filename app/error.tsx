"use client";
import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div dir="rtl" className="mx-auto max-w-md pt-[calc(2.5rem+env(safe-area-inset-top))] pb-[calc(2.5rem+env(safe-area-inset-bottom))] pl-[calc(2.5rem+env(safe-area-inset-left))] pr-[calc(2.5rem+env(safe-area-inset-right))] text-center">
      <h1 className="text-xl font-bold">حدث خطأ غير متوقع</h1>
      <p className="mt-2 text-sm text-muted-foreground">لم يضِع شيء مما حفظته سابقاً. جرّب مرة أخرى، وإن تكرر الخطأ فأبلغ المسؤول{error.digest ? ` (رمز: ${error.digest})` : ""}.</p>
      <div className="mt-5 flex justify-center gap-2">
        <button onClick={reset} className="rounded-md bg-[var(--brand)] px-4 py-2 text-sm font-bold text-primary-foreground">إعادة المحاولة</button>
        <a href="/dashboard" className="rounded-md border border-[var(--brand-border)] bg-card px-4 py-2 text-sm font-semibold">الرئيسية</a>
      </div>
    </div>
  );
}
