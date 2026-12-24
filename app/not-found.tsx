import type { Metadata } from "next";
export const metadata: Metadata = { title: "الصفحة غير موجودة" };

export default function NotFound() {
  return (
    <div dir="rtl" className="mx-auto max-w-md pt-[calc(2.5rem+env(safe-area-inset-top))] pb-[calc(2.5rem+env(safe-area-inset-bottom))] pl-[calc(2.5rem+env(safe-area-inset-left))] pr-[calc(2.5rem+env(safe-area-inset-right))] text-center">
      <h1 className="text-xl font-bold">الصفحة غير موجودة</h1>
      <p className="mt-2 text-sm text-muted-foreground">الرابط غير صحيح، أو أن الوثيقة حُذفت.</p>
      <a href="/dashboard" className="mt-5 inline-block rounded-md bg-[var(--brand)] px-4 py-2 text-sm font-bold text-primary-foreground">العودة إلى ملخص الأعمال</a>
    </div>
  );
}
