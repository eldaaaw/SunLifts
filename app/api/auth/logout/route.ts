import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { destroySession } from "@/lib/auth";
import { COOKIE_NAME } from "@/lib/session-cookie";

export async function POST() {
  const jar = await cookies();
  await destroySession(jar.get(COOKIE_NAME)?.value);
  jar.delete(COOKIE_NAME);
  return NextResponse.json({ ok: true });
}
