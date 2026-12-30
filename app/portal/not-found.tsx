import Link from "next/link";

export default function PortalNotFound() {
  return (
    <main dir="rtl" className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
      <h1 className="text-2xl font-semibold">الصفحة غير متاحة</h1>
      <p className="text-sm text-muted-foreground">قد تكون حُذفت أو ليست ضمن مبانيك.</p>
      <Link href="/portal" className="font-semibold text-primary">العودة إلى مبانيك</Link>
    </main>
  );
}
