import { NextResponse } from "next/server";
import { cookies, headers } from "next/headers";
import { destroyPortalSession } from "@/lib/portal-auth";
import { PORTAL_COOKIE, portalCookieOptions } from "@/lib/session-cookie";

// POST /portal/api/logout  يُحذف الكوكي دائماً، ولو كانت المنشأة موقوفة
export async function POST() {
  const jar = await cookies(), secure = (await headers()).get("x-forwarded-proto") === "https";
  await destroyPortalSession(jar.get(PORTAL_COOKIE)?.value).catch((e) => console.error("portal logout:", e));
  jar.set(PORTAL_COOKIE, "", { ...portalCookieOptions(secure), maxAge: 0 });
  return NextResponse.json({ ok: true });
}
