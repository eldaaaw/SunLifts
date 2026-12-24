/**
 * إنشاء منشأة ومديرها الأول (بدل إنشاء المدير من BASIC_AUTH_* سابقاً). بدور الإدارة لا بدور التشغيل:
 * elevator_app لا يكتب في tenants ولا ينفّذ create_tenant (ترحيل 003).
 *
 *   ADMIN_DATABASE_URL=postgres://<مالك القاعدة>@host/db \
 *     npx tsx scripts/create-tenant.ts --slug acme --name "شركة أكمي" --admin admin [--phone 05XXXXXXXX] [--display "المدير"]
 *
 * كلمة مرور المدير من الإدخال القياسي (سطر واحد)، فلا تظهر في قائمة العمليات ولا في سجل الأوامر.
 * في السيرفر المحلي: deploy/local/create-tenant.sh يسأل عن البيانات ويستدعي هذا السكربت.
 *
 * - الرمز موجود ولمنشأته مستخدمون => يُرفض (لا يُعدَّل حساب قائم).
 * - الرمز موجود بلا مستخدمين => يُضاف المدير إليها.
 * - الرمز جديد والمنشأة الأولية «default» بلا مستخدمين => تُسمّى بالرمز والاسم (يبقى التثبيت بمنشأة واحدة).
 * - وإلا => منشأة جديدة (create_tenant: الأدوار والخيارات والوحدات الأولية).
 */
import { Pool } from "pg";
import { normalizeCompanyCode } from "../lib/company-code";
import { checkPasswordStrength, hashPassword, USERNAME, USERNAME_HINT } from "../lib/password";
import { saudiMobile } from "../lib/phone";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}
function fail(msg: string): never {
  console.error(`create-tenant: ${msg}`);
  process.exit(1);
}
async function readStdinLine(): Promise<string> {
  if (process.stdin.isTTY) process.stderr.write("كلمة مرور المدير (تظهر أثناء الكتابة؛ الأفضل تمريرها عبر deploy/local/create-tenant.sh): ");
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString("utf8").split(/\r?\n/)[0] ?? "";
}

async function main() {
  const url = process.env.ADMIN_DATABASE_URL;
  if (!url) fail("ADMIN_DATABASE_URL مطلوب (دور مالك القاعدة، لا elevator_app)");
  const slug = normalizeCompanyCode(arg("slug")) ?? fail("--slug: رمز المنشأة حروف إنجليزية صغيرة وأرقام وشرطة (حتى 40، لا تبدأ ولا تنتهي بشرطة)، مثل acme أو al-noor");
  const name = (arg("name") ?? "").trim();
  if (!name || name.length > 200) fail("--name: اسم المنشأة مطلوب (حتى 200 حرف)");
  const username = (arg("admin") ?? "").trim();
  if (!USERNAME.test(username)) fail(`--admin: ${USERNAME_HINT}`);
  const phoneArg = arg("phone");
  const phone = phoneArg ? (saudiMobile(phoneArg) ?? fail("--phone: جوال سعودي مثل 05XXXXXXXX")) : "";
  const display = (arg("display") ?? "المدير").trim().slice(0, 100) || "المدير";
  const password = await readStdinLine();
  try { checkPasswordStrength(password); } catch (e) { fail((e as Error).message); }

  const pool = new Pool({ connectionString: url, max: 1 });
  const c = await pool.connect();
  try {
    await c.query("begin");
    let t = (await c.query(`select id from tenants where slug = $1`, [slug])).rows[0]?.id as string | undefined;
    let how = "existing";
    if (t) {
      const n = Number((await c.query(`select count(*) n from users where tenant_id = $1`, [t])).rows[0].n);
      if (n > 0) fail(`المنشأة «${slug}» لديها مستخدمون. أضف الحسابات من صفحة «الإدارة» داخل النظام.`);
    } else {
      const def = (await c.query(
        `select t.id from tenants t where t.slug = 'default' and not exists (select 1 from users u where u.tenant_id = t.id)`)).rows[0]?.id as string | undefined;
      if (def) {
        await c.query(`update tenants set slug = $2, name = $3 where id = $1`, [def, slug, name]);
        t = def; how = "renamed-default";
      } else {
        t = (await c.query(`select create_tenant($1, $2) as id`, [slug, name])).rows[0].id as string;
        how = "created";
      }
    }
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t]);   // insert_tenant_id() صارم: الإدراج في منشأة مربوطة
    const role = (await c.query(`select id from roles where tenant_id = $1 and is_admin order by created_at, id limit 1`, [t])).rows[0]?.id;
    if (!role) fail(`لا يوجد دور مدير في المنشأة «${slug}»`);
    await c.query(
      `insert into users (tenant_id, username, display_name, password_hash, role_id, phone) values ($1, $2, $3, $4, $5, $6)`,
      [t, username, display, await hashPassword(password), role, phone]);
    await c.query("commit");
    console.log(JSON.stringify({ ok: true, tenant: slug, admin: username, phone: phone || null, how }));
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
    await pool.end();
  }
}

main().catch((e) => { console.error(`create-tenant: ${(e as Error).message}`); process.exit(1); });
