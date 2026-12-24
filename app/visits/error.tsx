"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div dir="rtl" className="space-y-4 p-12 text-center">
      <p role="alert">تعذّر تحميل الزيارات. تحقق من الاتصال بقاعدة البيانات.</p>
      <button onClick={reset} className="rounded-xl bg-sky-100 px-5 py-3">
        إعادة المحاولة
      </button>
    </div>
  );
}
