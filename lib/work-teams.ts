import { pool, withTx } from "./db";
import { HttpError } from "./errors";
import { listTeam, type TeamMember } from "./team";

/** فرق العمل (db/migrations/020_team.sql): مشرف وأعضاء بأدوارهم في الفريق. الحساب الموقوف لا يظهر في الفريق */
export type WorkTeamMember = TeamMember & { teamRole: string };
export type WorkTeam = { id: string; name: string; supervisor: TeamMember | null; members: WorkTeamMember[] };
export type WorkTeamInput = { name: string; supervisorId: string | null; members: { userId: string; teamRole: string }[] };

const isUuid = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id);

export async function listWorkTeams(people?: TeamMember[]): Promise<WorkTeam[]> {
  const [all, teams, members] = await Promise.all([
    people ? Promise.resolve(people) : listTeam(),
    pool.query<{ id: string; name: string; supervisor_id: string | null }>(`select id, name, supervisor_id from work_teams order by name, created_at`),
    pool.query<{ team_id: string; user_id: string; team_role: string }>(`select team_id, user_id, team_role from work_team_members order by position, team_role`),
  ]);
  const byId = new Map(all.map((m) => [m.id, m]));
  return teams.rows.map((t) => ({
    id: t.id, name: t.name,
    supervisor: (t.supervisor_id && byId.get(t.supervisor_id)) || null,
    members: members.rows.filter((m) => m.team_id === t.id && byId.has(m.user_id) && m.user_id !== t.supervisor_id)
      .map((m) => ({ ...byId.get(m.user_id)!, teamRole: m.team_role })),
  }));
}

export function checkWorkTeamInput(v: Partial<Record<keyof WorkTeamInput, unknown>>): WorkTeamInput {
  const name = typeof v.name === "string" ? v.name.replace(/\s+/g, " ").trim() : "";
  if (!name) throw new HttpError(400, "اسم الفريق مطلوب");
  if (name.length > 80) throw new HttpError(400, "اسم الفريق طويل جداً");
  const supervisorId = v.supervisorId ? (isUuid(v.supervisorId) ? v.supervisorId : null) : null;
  if (v.supervisorId && !supervisorId) throw new HttpError(400, "المشرف غير صالح");
  const raw = Array.isArray(v.members) ? v.members : [];
  if (raw.length > 100) throw new HttpError(400, "عدد الأعضاء كبير جداً");
  const seen = new Set<string>();
  const members = raw.map((m) => {
    const userId = (m as { userId?: unknown })?.userId, role = (m as { teamRole?: unknown })?.teamRole;
    if (!isUuid(userId)) throw new HttpError(400, "اختر الموظف لكل عضو");
    if (userId === supervisorId) throw new HttpError(400, "المشرف لا يُضاف عضواً في فريقه نفسه");
    if (seen.has(userId)) throw new HttpError(400, "أُضيف الموظف نفسه مرتين");
    seen.add(userId);
    const teamRole = typeof role === "string" ? role.replace(/\s+/g, " ").trim() : "";
    if (teamRole.length > 60) throw new HttpError(400, "دور العضو طويل جداً");
    return { userId, teamRole };
  });
  return { name, supervisorId, members };
}

/** إنشاء (id = null) أو تعديل فريق: الاسم والمشرف، وتُستبدل قائمة الأعضاء كاملة بترتيبها */
export async function saveWorkTeam(id: string | null, input: WorkTeamInput): Promise<string> {
  if (id !== null && !isUuid(id)) throw new HttpError(404, "الفريق غير موجود");
  return withTx(async (c) => {
    const ids = [...input.members.map((m) => m.userId), ...(input.supervisorId ? [input.supervisorId] : [])];
    if (ids.length) {
      const found = Number((await c.query(`select count(*) n from users where id = any($1::uuid[]) and active`, [ids])).rows[0].n);
      if (found !== new Set(ids).size) throw new HttpError(400, "أحد الموظفين غير موجود أو موقوف");
    }
    let teamId = id;
    if (teamId) {
      const r = await c.query(`update work_teams set name = $2, supervisor_id = $3, updated_at = now() where id = $1`, [teamId, input.name, input.supervisorId]);
      if (!r.rowCount) throw new HttpError(404, "الفريق غير موجود (ربما حُذف)");
      await c.query(`delete from work_team_members where team_id = $1`, [teamId]);
    } else {
      teamId = (await c.query(`insert into work_teams (name, supervisor_id) values ($1, $2) returning id`, [input.name, input.supervisorId])).rows[0].id as string;
    }
    if (input.members.length) await c.query(
      `insert into work_team_members (team_id, user_id, team_role, position) select $1, x.u, x.r, x.p from unnest($2::uuid[], $3::text[], $4::int[]) as x(u, r, p)`,
      [teamId, input.members.map((m) => m.userId), input.members.map((m) => m.teamRole), input.members.map((_, i) => i)]);
    return teamId!;
  });
}

export async function deleteWorkTeam(id: string): Promise<string> {
  if (!isUuid(id)) throw new HttpError(404, "الفريق غير موجود");
  const r = await pool.query<{ name: string }>(`delete from work_teams where id = $1 returning name`, [id]);
  if (!r.rows[0]) throw new HttpError(404, "الفريق غير موجود (ربما حُذف)");
  return r.rows[0].name;
}
