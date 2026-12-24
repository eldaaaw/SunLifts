import { NextResponse } from "next/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { audit, checkPasswordStrength, hashPassword, requireUser, verifyPassword } from "@/lib/auth";
import { HttpError } from "@/lib/errors";
import { handleError } from "@/lib/http";

const body = z.object({ current: z.string().min(1).max(200), next: z.string().max(200) });

// POST /api/auth/password => تغيير كلمة مرور المستخدم الحالي (لأي مستخدم، بلا صلاحية خاصة)
export async function POST(req: Request) {
  try {
    const me = await requireUser();
    const { current, next } = body.parse(await req.json());
    const row = (await pool.query(`select password_hash from users where id = $1`, [me.id])).rows[0];
    if (!row || !(await verifyPassword(current, row.password_hash))) throw new HttpError(400, "كلمة المرور الحالية غير صحيحة");
    checkPasswordStrength(next);
    await pool.query(`update users set password_hash = $2 where id = $1`, [me.id, await hashPassword(next)]);
    await audit(me, "password.change", me.username);
    return NextResponse.json({ ok: true });
  } catch (e) { return handleError(e); }
}
