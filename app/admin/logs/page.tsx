import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { pageGuard } from "@/lib/auth";
import { listAudit } from "@/lib/admin";
import { AppShell } from "@/components/app-shell";
import { fmtDateTime } from "@/components/archive-ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "سجل العمليات" };

const LIMIT = 200;
const ACTION: Record<string, string> = {
  login: "دخول", "login.failed": "محاولة دخول فاشلة", "password.change": "تغيير كلمة المرور",
  "user.create": "إضافة مستخدم", "user.update": "تعديل مستخدم", "user.delete": "حذف مستخدم",
  "company.update": "تعديل بيانات المنشأة",
  "brand.upload": "رفع ملف للمنشأة", "brand.remove": "إزالة ملف للمنشأة",
  confirm: "تأكيد بكلمة المرور", "confirm.failed": "تأكيد فاشل بكلمة المرور",
  "role.create": "إضافة دور", "role.update": "تعديل دور", "role.delete": "حذف دور",
  "contract.state.cancelled": "إلغاء عقد", "contract.state.active": "تفعيل عقد", "contract.state.pending": "عقد قيد الانتظار",
  "contract.visits.off": "تحويل عقد إلى معاملة فقط (بلا زيارات)", "contract.visits.on": "تفعيل الزيارات الدورية لعقد",
  "contract.delete": "حذف عقد نهائياً", "contracts.import": "استيراد عقود من ملف", "tv.rotate": "تغيير رابط شاشة المكتب", "ticket.create": "تسجيل بلاغ", "ticket.resolve": "إغلاق بلاغ", "ticket.reopen": "إعادة فتح بلاغ", "ticket.delete": "حذف بلاغ", "ticket.assign": "تكليف بلاغ",
  "ticket.acknowledge": "استلام بلاغ", "ticket.arrive": "وصول إلى موقع بلاغ", "ticket.note": "ملاحظة على بلاغ", "ticket.priority": "تغيير أهمية بلاغ", "ticket.escalate": "تصعيد بلاغ يدوياً",
  "ticket.part.reserve": "حجز قطعة لبلاغ", "ticket.part.consume": "صرف قطعة لبلاغ", "ticket.part.release": "إلغاء حجز قطعة", "ticket.part.return": "إرجاع قطعة من بلاغ", "ticket.parts.quote": "إضافة قطع بلاغ إلى عرض سعر",
  "part.create": "إضافة قطعة غيار", "part.update": "تعديل قطعة غيار", "part.receipt": "استلام كمية للمخزون", "part.adjustment": "تسوية جرد",
  "ticket.unassign": "إلغاء تكليف بلاغ", "work-team.create": "إنشاء فريق عمل", "work-team.update": "تعديل فريق عمل", "work-team.delete": "حذف فريق عمل", "external.create": "إضافة جهة خارجية", "external.update": "تعديل جهة خارجية", "external.delete": "حذف جهة خارجية", "external-transaction.create": "تسجيل تعامل خارجي على عقد", "external-transaction.delete": "حذف تعامل خارجي", "invoice.create": "إصدار فاتورة على عقد", "invoice.delete": "حذف فاتورة", "payment.create": "تسجيل تحصيل", "payment.delete": "حذف تحصيل", "commission.adjust": "تسوية عمولة", "commission.adjust-delete": "حذف تسوية عمولة", "building.create": "إضافة مبنى", "building.update": "تعديل مبنى", "building.delete": "حذف مبنى", "elevator.create": "إضافة مصعد", "elevator.update": "تعديل مصعد", "elevator.delete": "حذف مصعد", "contract.elevators": "تحديد مصاعد العقد", "contract.renew": "تجديد عقد", "civil-defense.file": "رفع معاملة الدفاع المدني", "civil-defense.unfile": "إلغاء رفع المعاملة",
  "civil-defense.create": "جدولة مساندة", "civil-defense.update": "تعديل مساندة", "civil-defense.delete": "حذف مساندة",
  "civil-defense.proof": "رفع إثبات مساندة", "civil-defense.proof-delete": "حذف إثبات مساندة",
  "task.create": "إضافة مهمة", "task.update": "تعديل مهمة", "task.done": "إنجاز مهمة", "task.reopen": "إعادة فتح مهمة", "task.delete": "حذف مهمة",
  "contract.renewal.note": "ملاحظة على تجديد عقد", "contract.renewal.decline": "تسجيل أن العقد لن يُجدَّد", "contract.renewal.reopen": "إعادة عقد إلى قائمة التجديد",
  "receivable.followup": "متابعة تحصيل", "finance.aging.export": "تصدير أعمار الذمم", "finance.statement.pdf": "تحميل كشف حساب عميل",
  "portal.invite": "دعوة مستخدم للبوابة", "portal.reinvite": "تجديد دعوة البوابة", "portal.update": "تعديل وصول مستخدم البوابة", "portal.revoke": "إلغاء وصول مستخدم البوابة",
  "portal.accept": "قبول دعوة البوابة", "portal.login": "دخول إلى البوابة", "portal.login.failed": "محاولة دخول خاطئة للبوابة", "portal.ticket": "بلاغ من البوابة", "portal.statement": "تحميل كشف حساب من البوابة", "portal.pm.pdf": "تحميل تقرير صيانة من البوابة",
  "pm.schedule.create": "إضافة جدول صيانة وقائية", "pm.schedule.update": "تعديل جدول صيانة وقائية", "pm.schedule.pause": "إيقاف جدول صيانة وقائية", "pm.schedule.resume": "استئناف جدول صيانة وقائية", "pm.schedule.delete": "حذف جدول صيانة وقائية",
  "pm.visit.start": "بدء زيارة صيانة وقائية", "pm.visit.reschedule": "تغيير موعد زيارة صيانة وقائية", "pm.visit.assign": "تكليف زيارة صيانة وقائية", "pm.visit.complete": "إنهاء زيارة صيانة وقائية",
  "pm.visit.quote": "عرض سعر من زيارة صيانة وقائية", "pm.visit.pdf": "تحميل تقرير صيانة وقائية", "pm.visit.share": "مشاركة تقرير صيانة وقائية",
  "client.notes": "ملاحظات عميل", "client.blacklist": "إضافة عميل للقائمة السوداء", "client.unblacklist": "رفع حظر عميل",
};
// العمليات الحساسة تُلوَّن نقطتها: الحمراء للفشل والحذف، والكهرمانية للحظر والإيقاف
const tone = (a: string) => (/failed|delete|blacklist$/.test(a) ? "bg-red-500" : /unblacklist|cancelled/.test(a) ? "bg-amber-500" : "bg-slate-300");

export default async function LogsPage() {
  await pageGuard("users.manage");
  const audit = await listAudit(LIMIT);
  return (
    <AppShell active="admin">
      <div className="space-y-5">
        <Link href="/admin" className="-ms-1 inline-flex min-h-9 items-center gap-0.5 rounded-md text-sm font-medium text-primary hover:underline">
          <ChevronRight aria-hidden="true" className="size-4" />الإدارة
        </Link>
        <header>
          <h1 className="type-large-title">سجل العمليات</h1>
          <p className="mt-1 text-sm text-muted-foreground">آخر {LIMIT} عملية حساسة: الدخول، وتغييرات المستخدمين والأدوار، والحذف والإلغاء، والتأكيد بكلمة المرور.</p>
        </header>
        <div className="overflow-x-auto rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-xs text-muted-foreground">
              <tr className="border-b border-border/40">{["الوقت", "المستخدم", "العملية", "التفاصيل"].map((h) => <th key={h} scope="col" className="px-5 py-3 text-start font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border/40">
              {audit.map((a) => (
                <tr key={a.id} className="transition-colors hover:bg-muted/40">
                  <td className="whitespace-nowrap px-5 py-3 tabular-nums text-muted-foreground">{fmtDateTime(a.at)}</td>
                  <td className="px-5 py-3"><bdi dir="ltr">{a.username ?? "—"}</bdi></td>
                  <td className="px-5 py-3"><span className="inline-flex items-center gap-2"><span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${tone(a.action)}`} />{ACTION[a.action] ?? a.action}</span></td>
                  <td className="max-w-[24rem] truncate px-5 py-3 text-muted-foreground" title={[a.target, a.detail].filter(Boolean).join(" · ")}>{[a.target, a.detail].filter(Boolean).join(" · ") || "—"}</td>
                </tr>
              ))}
              {audit.length === 0 && <tr><td colSpan={4} className="px-5 py-10 text-center text-muted-foreground">لا توجد عمليات بعد</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
