import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { TeamDirectory } from "@/components/team-directory";
import { pageGuard } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { listTeam } from "@/lib/team";
import { listWorkTeams } from "@/lib/work-teams";
import { listRoles, listUsers } from "@/lib/admin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "فريق العمل" };

// دليل الموظفين وفرق العمل: الحسابات الفعّالة بجوالاتها وتخصصاتها (من الإدارة)، والفرق بمشرفيها وأعضائها.
// الموردون والمتعاونون ليسوا من الفريق: صفحتهم /external
// إضافة الموظفين وإدارة الفرق لمن يدير المستخدمين
export default async function TeamPage() {
  const me = await pageGuard("team.view");
  const canAdd = can(me, "users.manage");
  // للمدير: الحسابات كاملة لنافذة «تعديل المستخدم» من ملف الموظف
  const [members, roles, users] = await Promise.all([listTeam(), canAdd ? listRoles() : Promise.resolve([]), canAdd ? listUsers() : Promise.resolve([])]);
  const teams = await listWorkTeams(members);
  return (
    <AppShell active="team">
      <TeamDirectory members={members} teams={teams} meId={me.id} canAdd={canAdd} roles={roles} users={users} />
    </AppShell>
  );
}
