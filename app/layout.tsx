import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";
import "./brand.css"; // أسماء توافقية للهوية مرتبطة بالألوان الدلالية في globals.css
import { companyBrand } from "@/lib/company";

// خط مضمّن للوثائق ومعاينة PDF؛ واجهة التطبيق تستخدم خط النظام من globals.css.
const font = IBM_Plex_Sans_Arabic({ subsets: ["arabic", "latin"], weight: ["400", "500", "600", "700"], variable: "--font-document" });

// Edge-to-edge backgrounds; each screen shell owns its safe-area padding.
// Keep browser zoom enabled. Do not pad body: portals and print pages have separate layouts.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

// عنوان التبويب: «الصفحة | اسم المنشأة» من «بيانات المنشأة»، وإلا اسم المنتج المحايد.
// أيقونة التبويب: المرفوعة في «ملفات المنشأة»، وإلا الرمز المحايد public/app-icon.png
export async function generateMetadata(): Promise<Metadata> {
  const brand = await companyBrand();
  return { title: { default: "عقود وعروض أسعار المصاعد", template: `%s | ${brand.name}` }, icons: { icon: brand.iconUrl ?? "/app-icon.png" } };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body className={`${font.variable} min-h-screen bg-background font-sans`}>
        {children}
        {/* إشعارات قصيرة بعد الحفظ أو الخطأ (sonner) */}
        <Toaster dir="rtl" position="top-center" richColors toastOptions={{ className: "font-sans" }} />
      </body>
    </html>
  );
}
