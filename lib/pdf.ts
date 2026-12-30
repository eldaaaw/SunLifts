import puppeteer, { type Browser, type Page } from "puppeteer";
import { signPrintToken } from "./print-token";
import { internalKey } from "./session-cookie";
import { requireTenantId } from "./db";
import type { PdfMode } from "./types";
import { HttpError } from "./errors";

/**
 * لماذا Puppeteer وليس @react-pdf؟
 *  - نستخدم نفس مكوّن DocumentSheet للمعاينة وللـ PDF => تطابق 100% (WYSIWYG).
 *  - محرك Chromium يتعامل مع العربية (RTL + تشكيل الحروف + الأرقام) بدقة كاملة.
 *
 * على Vercel/Lambda: استبدل "puppeteer" بـ "puppeteer-core" + "@sparticuz/chromium".
 */
let browserPromise: Promise<Browser> | null = null;

function getBrowser() {
  if (!browserPromise) {
    browserPromise = puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--font-render-hinting=none"],
    });
    browserPromise.then((b) => b.on("disconnected", () => (browserPromise = null)));
  }
  return browserPromise;
}

/** طلب من صفحة الطباعة مسموح: أصل التطبيق نفسه فقط، أو data:/blob: (محتوى داخل الصفحة) */
export function printRequestAllowed(url: string, origin: string): boolean {
  if (url.startsWith("data:") || url.startsWith("blob:")) return true;
  try { return new URL(url).origin === origin; } catch { return false; }
}

/**
 * حارس صفحة الطباعة: Chrome بلا واجهة لا يطلب شيئاً خارج أصل التطبيق (لا SSRF من محتوى الوثيقة، ولا تتبّع)،
 * والمفتاح الداخلي يُضاف لطلبات الأصل نفسه فقط، فلا يتسرّب إلى أي مضيف آخر (كان setExtraHTTPHeaders يرسله لكل طلب).
 */
export async function guardPrintPage(page: Page, origin: string, key: string, tenantId: string): Promise<void> {
  await page.setRequestInterception(true);
  page.on("request", (r) => {
    if (r.isInterceptResolutionHandled()) return;
    const url = r.url();
    if (!printRequestAllowed(url, origin)) { void r.abort("blockedbyclient"); return; }
    const inline = url.startsWith("data:") || url.startsWith("blob:");
    // مستأجر الطلب يرافق المفتاح الداخلي (lib/request-tenant.ts لا يقبل x-tenant-id إلا معه)، ولأصل التطبيق وحده
    void r.continue(inline ? undefined : { headers: { ...r.headers(), "x-internal-key": key, "x-tenant-id": tenantId } });
  });
}

// المنصات تحدد PORT بنفسها؛ Puppeteer يفتح التطبيق من داخل الحاوية نفسها
const baseUrl = () => process.env.INTERNAL_BASE_URL || `http://localhost:${process.env.PORT ?? 3000}`;

/** وثيقة (عقد/عرض سعر/مرفقات) */
export async function renderPdf(id: string, mode: PdfMode, part = "contract"): Promise<Buffer> {
  return printUrl(`${baseUrl()}/print/${id}?mode=${mode}&part=${part}&t=${signPrintToken(id, mode, part)}`);
}

/** تقرير (عقود/عروض/مناديب/حالة المنشأة). qs = المرشحات بصيغتها القانونية؛ يُوقَّع بها الرمز فلا تُعدَّل. */
export async function renderReportPdf(kind: string, qs: string): Promise<Buffer> {
  const sig = signPrintToken(`report:${kind}`, "full", qs);
  return printUrl(`${baseUrl()}/print/report/${kind}?${qs ? `${qs}&` : ""}t=${sig}`);
}

/** خطاب إخلاء مسؤولية محفوظ (contract_disclaimers): يُرسم من لقطته المحفوظة */
export async function renderDisclaimerPdf(id: string, mode: PdfMode): Promise<Buffer> {
  return printUrl(`${baseUrl()}/print/disclaimer/${id}?mode=${mode}&t=${signPrintToken(`disclaimer:${id}`, mode, "disclaimer")}`);
}

/** خطاب مطالبة مالية من مطالبة السجل المالي (invoices) */
export async function renderClaimPdf(invoiceId: string, mode: PdfMode): Promise<Buffer> {
  return printUrl(`${baseUrl()}/print/claim/${invoiceId}?mode=${mode}&t=${signPrintToken(`claim:${invoiceId}`, mode, "claim")}`);
}

/** تقرير معاينة موقع */
export async function renderInspectionPdf(id: string): Promise<Buffer> {
  return printUrl(`${baseUrl()}/print/inspection/${id}?t=${signPrintToken(`inspection:${id}`, "full", "inspection")}`);
}

/** تقرير زيارة صيانة وقائية مكتملة */
export async function renderPmVisitPdf(id: string): Promise<Buffer> {
  return printUrl(`${baseUrl()}/print/pm/${id}?t=${signPrintToken(`pm:${id}`, "full", "pm")}`);
}

/** ستيكرات مصاعد العقد (A5، صفحة لكل مصعد). ids بترتيبها كما في الرابط؛ base = عنوان الموقع لرابط رمز QR */
export async function renderStickersPdf(rootId: string, ids: string[], base: string): Promise<Buffer> {
  const list = ids.join(",");
  const sig = signPrintToken(`stickers:${rootId}`, "full", `${list}|${base}`);
  return printUrl(`${baseUrl()}/print/stickers/${rootId}?ids=${list}&b=${encodeURIComponent(base)}&t=${sig}`);
}

/** تقرير الفواتير الضريبية (المشتريات). qs = المرشحات بصيغتها القانونية؛ يُوقَّع بها الرمز فلا تُعدَّل */
export async function renderTaxInvoicesPdf(qs: string): Promise<Buffer> {
  const sig = signPrintToken("tax-invoices", "full", qs);
  return printUrl(`${baseUrl()}/print/tax-invoices?${qs ? `${qs}&` : ""}t=${sig}`);
}

/** كشف حساب موظف (الرواتب). qs = الفترة بصيغتها القانونية */
export async function renderPayrollStatementPdf(id: string, qs: string): Promise<Buffer> {
  const sig = signPrintToken(`payroll:${id}`, "full", qs);
  return printUrl(`${baseUrl()}/print/payroll/${id}?${qs ? `${qs}&` : ""}t=${sig}`);
}

export async function renderAccountStatementPdf(id: string, qs: string): Promise<Buffer> {
  const sig = signPrintToken(`account:${id}`, "full", qs);
  return printUrl(`${baseUrl()}/print/accounts/${id}?${qs ? `${qs}&` : ""}t=${sig}`);
}

/** كشف حساب عميل: البنود المفتوحة وأعمارها. portalUserId: بنطاق مستخدم البوابة، داخل الرمز الموقَّع فلا يُحذف */
export async function renderClientStatementPdf(clientId: string, portalUserId = ""): Promise<Buffer> {
  return printUrl(`${baseUrl()}/print/statement/${clientId}?p=${portalUserId}&t=${signPrintToken(`statement:${clientId}`, "full", `statement:${portalUserId}`)}`);
}

async function printUrl(url: string): Promise<Buffer> {

  const page = await (await getBrowser()).newPage();
  try {
    // بوابة الدخول (middleware.ts) تشمل صفحة الطباعة وصور التوقيع والختم، فنرسل المفتاح الداخلي لأصل التطبيق وحده، ونحجب ما سواه
    await guardPrintPage(page, new URL(url).origin, await internalKey(), await requireTenantId());
    // لا نفعّل وضع الطباعة هنا: page.pdf() يطبع بوضع الطباعة تلقائياً، وتفعيله قبل الفتح كان يُخفي القياس فتنحشر الوثيقة في صفحة واحدة
    await page.goto(url, { waitUntil: "networkidle0", timeout: 30_000 }).catch((e: Error) => {
      // عنوان الطباعة الداخلي خاطئ أو التطبيق لا يعمل عليه: رسالة تحدد السبب بدل «خطأ غير متوقع»
      if (/ERR_CONNECTION_REFUSED|ERR_NAME_NOT_RESOLVED|ERR_ADDRESS_UNREACHABLE/.test(e.message))
        throw new HttpError(503, `تعذّر على مولّد PDF الوصول إلى التطبيق على ${new URL(url).origin}. تحقق من INTERNAL_BASE_URL (أو PORT) في إعدادات الخادم.`);
      throw e;
    });
    // الصفحات تُقسَّم بالمتصفح بعد قياس المحتوى (paged-document.tsx)؛ ننتظر إشارة الجاهزية
    // (في الملف المجمّع bundle عدة وثائق في الصفحة نفسها: ننتظر جاهزية كلها)
    await page.waitForFunction(() => {
      const roots = [...document.querySelectorAll<HTMLElement>("[data-paged-ready]")];
      return roots.length > 0 && roots.every((r) => r.dataset.pagedReady === "true");
    }, { timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready);           // انتظر الخطوط
    await page.evaluate(() =>                                   // انتظر الصور (الورق الرسمي/التوقيع/الختم)
      Promise.all([...document.images].map((i) => (i.complete ? 1 : new Promise((r) => (i.onload = i.onerror = r)))))
    );
    // التقارير ذات الجداول العريضة تُرسم أفقية (PagedDocument landscape) فتُطبع كذلك
    const landscape = await page.evaluate(() => !!document.querySelector('[data-orientation="landscape"]'));
    const pdf = await page.pdf({
      format: "A4",
      landscape,
      printBackground: true,
      preferCSSPageSize: true,                                  // @page في CSS هو المرجع
      margin: { top: 0, right: 0, bottom: 0, left: 0 },         // الهوامش تُدار داخل DocumentSheet
    });
    return Buffer.from(pdf);
  } finally {
    await page.close();
  }
}
