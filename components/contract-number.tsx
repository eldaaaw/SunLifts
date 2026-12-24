/**
 * رقم العقد كما يُعرض في القوائم والرؤوس: الرقم الجديد، ثم رقمه القديم خافتاً إن وُجد
 *   26-0011 (مرجع قديم: 20/48)
 * كل رقم معزول باتجاه LTR داخل السطر العربي فلا تنقلب الشرطة أو الشرطة المائلة. بلا حالة: يعمل في الخادم والعميل.
 */
export function ContractNumber({ serial, legacy, fallback = "مسودة", className }: {
  serial: string | null | undefined; legacy?: string | null; fallback?: string; className?: string;
}) {
  const old = legacy?.trim();
  return (
    <span className={className}>
      <bdi dir="ltr" className="tabular-nums">{serial || fallback}</bdi>
      {old && <span className="font-normal text-muted-foreground"> (مرجع قديم: <bdi dir="ltr" className="tabular-nums">{old}</bdi>)</span>}
    </span>
  );
}
