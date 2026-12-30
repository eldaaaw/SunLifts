import type { Metadata } from "next";
import { portalBrand } from "@/lib/portal-auth";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const b = await portalBrand();
  // same-origin: رابط الدعوة لا يخرج في Referer إلى موقع آخر
  return { title: { default: `بوابة العملاء | ${b.name}`, template: `%s | ${b.name}` }, icons: { icon: b.iconUrl ?? "/app-icon.png" }, robots: { index: false, follow: false }, referrer: "same-origin" };
}
export default function PortalLayout({ children }: { children: React.ReactNode }) { return children; }
