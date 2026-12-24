import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";

// الصفحة الرئيسية = أول صفحة يملك المستخدم صلاحيتها
export default async function Home() {
  const me = await currentUser();
  if (!me) redirect("/login");
  if (can(me, "dashboard.view")) redirect("/dashboard");
  if (can(me, "contracts.view")) redirect("/contracts");
  if (can(me, "quotes.view")) redirect("/quotes");
  redirect("/notifications");
}
