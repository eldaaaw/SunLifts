import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";
import { promisify } from "util";
import { HttpError } from "./errors";

/** كلمات المرور وقاعدة اسم المستخدم: بلا اعتماد على Next أو القاعدة (يستعملها التطبيق وسكربت إنشاء المنشأة) */
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 64);
  return `scrypt$${salt.toString("hex")}$${h.toString("hex")}`;
}
export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, saltHex, hashHex] = stored.split("$");
  if (alg !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const got = await scrypt(pw, Buffer.from(saltHex, "hex"), expected.length);
  return got.length === expected.length && timingSafeEqual(got, expected);
}
export function checkPasswordStrength(pw: string) {
  if (pw.length < 8) throw new HttpError(400, "كلمة المرور 8 أحرف على الأقل");
  if (pw.length > 200) throw new HttpError(400, "كلمة المرور طويلة جداً");
}
export const USERNAME = /^[A-Za-z0-9._@-]{3,50}$/;
export const USERNAME_HINT = "اسم المستخدم: 3 إلى 50 حرفاً إنجليزياً أو أرقاماً أو . _ - @";
