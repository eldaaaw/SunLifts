import pkg from "@/package.json";
import { pool } from "@/lib/db";
import { todayRiyadh } from "@/lib/dates";
import { companyBrand } from "@/lib/company";

/** حالة حقيقية لا شعار ثابت: يُفحص الاتصال بقاعدة البيانات (بمهلة قصيرة) عند كل عرض */
async function databaseOk(): Promise<boolean> {
  try {
    await Promise.race([
      pool.query("select 1"),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 1500)),
    ]);
    return true;
  } catch {
    return false;
  }
}


/** تذييل هادئ أسفل كل صفحة: الحقوق والإصدار، وحالة النظام ورابط الدعم */
export async function Footer() {
  const [ok, brand] = await Promise.all([databaseOk(), companyBrand()]);
  // بريد الدعم: SUPPORT_EMAIL من البيئة إن وُجد، وإلا بريد المنشأة المحفوظ في الإعدادات
  const email = process.env.SUPPORT_EMAIL?.trim() || brand.email || null;
  const year = todayRiyadh().slice(0, 4);
  return (
    <footer className="mt-auto hidden w-full border-t border-border/40 md:block print:hidden">
      <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-3 px-4 py-6 text-xs text-muted-foreground md:flex-row md:px-6">
        <p className="text-center md:text-start">
          © <bdi>{year}</bdi> {brand.name}. جميع الحقوق محفوظة.
          <span className="ms-2 whitespace-nowrap text-muted-foreground/70">الإصدار <bdi dir="ltr">{pkg.version}</bdi></span>
        </p>
        <div className="flex items-center gap-6">
          <span role="status" className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${ok ? "bg-green-500" : "bg-amber-500"}`} />
            {ok ? "النظام يعمل بكفاءة" : "تعذّر الاتصال بقاعدة البيانات"}
          </span>
          {email && (
            <a href={`mailto:${email}?subject=${encodeURIComponent(`طلب دعم فني — ${brand.name}`)}`} title={email}
              className="rounded-md transition-colors hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
              الدعم الفني
            </a>
          )}
        </div>
      </div>
    </footer>
  );
}
