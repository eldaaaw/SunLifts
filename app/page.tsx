import { redirect } from "next/navigation";
import { currentUserForPage } from "@/lib/auth";
import { can } from "@/lib/permissions";

// الصفحة الرئيسية = أول صفحة يملك المستخدم صلاحيتها
export default async function Home() {
  const me = await currentUserForPage();
  if (!me) redirect("/login");
  if (can(me, "dashboard.view")) redirect("/dashboard");
  if (can(me, "contracts.view")) redirect("/contracts");
  if (can(me, "quotes.view")) redirect("/quotes");
  redirect("/notifications");
}
