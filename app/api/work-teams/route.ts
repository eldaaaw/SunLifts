import { NextResponse } from "next/server";
import { audit, requirePerm } from "@/lib/auth";
import { handleError } from "@/lib/http";
import { checkWorkTeamInput, saveWorkTeam } from "@/lib/work-teams";

// POST /api/work-teams  { name, supervisorId, members: [{ userId, teamRole }] }  فريق جديد (لمن يدير المستخدمين)
export async function POST(req: Request) {
  try {
    const me = await requirePerm("users.manage");
    const input = checkWorkTeamInput(await req.json().catch(() => ({})));
    const id = await saveWorkTeam(null, input);
    await audit(me, "work-team.create", input.name, `${input.members.length} أعضاء`);
    return NextResponse.json({ id }, { status: 201 });
  } catch (e) { return handleError(e); }
}
