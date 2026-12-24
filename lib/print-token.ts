import { createHmac, timingSafeEqual } from "crypto";
import { secret } from "./secrets";

// صفحة /print/[id] لا يجب أن تكون عامة. نوقّع (id + mode) برمز HMAC لا يعرفه إلا الخادم.
// السرّ RENDER_SECRET (lib/secrets.ts): الرمز يُولَّد ويُتحقق منه داخل السيرفر نفسه أثناء توليد PDF، فلا يحتاج قبول سرّ قديم.
// البادئة "print:" تفصل هذه الرموز عن المفتاح الداخلي الموقَّع بالسرّ نفسه ("internal:print" في lib/session-cookie.ts).
export const signPrintToken = (id: string, mode: string, part = "contract") =>
  createHmac("sha256", secret("render")).update(`print:${id}:${mode}:${part}`).digest("hex");

export function verifyPrintToken(id: string, mode: string, token: string, part = "contract") {
  const a = Buffer.from(signPrintToken(id, mode, part));
  const b = Buffer.from(token ?? "");
  return a.length === b.length && timingSafeEqual(a, b);
}
