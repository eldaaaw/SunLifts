import type { Metadata } from "next";
import { PortalInviteForm } from "@/components/portal-forms";
import { PortalGate } from "@/components/portal-shell";
import { companyBrand, tenantBrand } from "@/lib/company";
import { INVITE_INVALID, readInvite } from "@/lib/portal-auth";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "دعوة بوابة العملاء" };

// الفتح لا يستهلك الدعوة (معاينات واتساب تفتح الروابط)؛ تُستهلك عند إنشاء كلمة المرور
export default async function PortalInvite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, u = await readInvite(token);
  if (!u) return <PortalGate brand={await companyBrand()} title="الدعوة غير صالحة" text={INVITE_INVALID} />;
  return <PortalGate brand={await tenantBrand(u.tenantId)} title={`أهلاً ${u.name}`} text="أنشئ كلمة المرور لتدخل بوابة العملاء."><PortalInviteForm token={token} phone={u.phone} /></PortalGate>;
}
