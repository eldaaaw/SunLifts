import { notFound, redirect } from "next/navigation";
import { pool } from "@/lib/db";
import { pageGuard } from "@/lib/auth";
import { elevatorContract } from "@/lib/assets";

export const dynamic = "force-dynamic";

/**
 * رابط رمز QR على ستيكر المصعد: /e/<المصعد> ← النسخة الحالية من عقده الفعّال (أو أحدث عقد يشمله) وتُفتح نافذة المصعد.
 * يتطلب تسجيل الدخول (بوابة middleware) وصلاحية عرض العقود.
 */
export default async function ElevatorLink({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await pageGuard("contracts.view");
  const rootId = await elevatorContract(id);
  if (!rootId) notFound();
  const doc = (await pool.query(
    `select id from documents where root_id = $1 order by (status = 'confirmed') desc, revision desc limit 1`, [rootId])).rows[0];
  if (!doc) notFound();
  redirect(`/documents/${doc.id}?elevator=${id}`);
}
