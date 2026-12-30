import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_NAME, isInternal, PORTAL_COOKIE, verifyPortalSigned, verifySigned } from "./lib/session-cookie";

/**
 * اسم الملف middleware.ts يعمل في Next 15 (المثبّتة في package.json) وفي Next 16 (مع تحذير بأنه سيُسمّى proxy.ts مستقبلاً).
 * ملاحظة: في Next 15 لا يُقرأ ملف باسم proxy.ts أبداً، فلا تُعد تسميته إلا بعد الترقية إلى Next 16.
 * بوابة الدخول: كل الطلبات تحتاج جلسة صالحة التوقيع، عدا صفحة الدخول ونقطة الفحص وشعار الشركة.
 * هنا فحص خفيف فقط (التوقيع)؛ فحص الجلسة من القاعدة والصلاحيات يتمان في lib/auth.ts داخل كل صفحة ومسار.
 * Puppeteer (توليد PDF من داخل الحاوية) يرسل مفتاحاً داخلياً x-internal-key بدل الجلسة.
 */
const TV = ["/tv/board", "/api/tv/board", "/api/tv/events"];
// ملفات الهوية العامة: الشعاران والأيقونة (lib/brand-slots.ts، public) والرمز المحايد.
// الورق الرسمي والتوقيعان والختم ليست هنا: تحتاج جلسة أو المفتاح الداخلي.
// التسجيل الذاتي عام (يرد 404 بنفسه ما لم يُفعَّل SIGNUP_ENABLED)
const PUBLIC = ["/login", "/api/auth/login", "/api/health", "/favicon.ico", "/app-icon.png", "/signup", "/api/signup", "/api/signup/slug", "/forgot", "/api/auth/forgot", "/api/auth/reset",
  "/api/brand/logo", "/api/brand/logo_header", "/api/brand/icon"];

// بوابة العملاء: ما يُفتح منها بلا جلسة بوابة. البقية بكوكي البوابة وحده؛ كوكي الموظف لا يفتحها، وكوكيها لا يفتح غيرها
const PORTAL_PUBLIC = ["/portal/login", "/portal/api/login", "/portal/api/logout", "/portal/api/invite"];

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isPortal = pathname === "/portal" || pathname.startsWith("/portal/");
  const isApi = pathname.startsWith("/api/") || pathname.startsWith("/portal/api/");

  // حماية CSRF إضافية: الطلبات المُغيِّرة من موقع آخر تُرفض
  if (isApi && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const origin = req.headers.get("origin");
    if (origin) {
      try { if (new URL(origin).host !== (req.headers.get("host") ?? "")) return NextResponse.json({ error: "طلب مرفوض" }, { status: 403 }); }
      catch { return NextResponse.json({ error: "طلب مرفوض" }, { status: 403 }); }
    }
  }

  if (isPortal) {
    if (PORTAL_PUBLIC.includes(pathname) || pathname.startsWith("/portal/invite/")) return NextResponse.next();
    if (await verifyPortalSigned(req.cookies.get(PORTAL_COOKIE)?.value)) return NextResponse.next();
    if (isApi) return NextResponse.json({ error: "انتهت الجلسة. سجّل الدخول من جديد." }, { status: 401 });
    const to = req.nextUrl.clone();
    to.pathname = "/portal/login"; to.search = "";
    return NextResponse.redirect(to);
  }

  if (PUBLIC.includes(pathname) || pathname.startsWith("/s/")) return NextResponse.next();   // /s/ = رابط مشاركة مؤقت موقَّع (انظر lib/share.ts)
  // شاشة المكتب (تلفاز بلا دخول): الصفحة ومسار بياناتها وقناة أوامرها الفورية تتحقق بنفسها من المفتاح السري في الرابط (lib/tv-board.ts)
  if (TV.includes(pathname)) return NextResponse.next();
  if (await isInternal(req.headers.get("x-internal-key"))) return NextResponse.next();
  if (await verifySigned(req.cookies.get(COOKIE_NAME)?.value)) return NextResponse.next();

  if (isApi) return NextResponse.json({ error: "انتهت الجلسة. سجّل الدخول من جديد." }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname !== "/" ? `?next=${encodeURIComponent(pathname + req.nextUrl.search)}` : "";
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!_next/static|_next/image).*)"] };
