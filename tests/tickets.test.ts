import { after, before, test, inDefaultTenant, runtimeUrl, useDefaultTenant } from "./helpers/tenant";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { defaultReceiverId } from "../lib/tickets";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.TICKETS_TEST_DATABASE_URL;
if (!url || !/^elevator_tickets_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set TICKETS_TEST_DATABASE_URL to a dedicated elevator_tickets_test_* database; its schema will be reset.");
process.env.DATABASE_URL = runtimeUrl(url);   // library code runs as elevator_app, like production

let db: typeof import("../lib/db");
let tickets: typeof import("../lib/tickets-db");
const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
const q = (sql: string, p: unknown[] = []) => db.db.query(sql, p);

let admin: string, viewer: string, noPerm: string, inactive: string;
let viewerRole: string, plainRole: string;
const user = async (username: string, displayName: string, roleId: string, active = true) =>
  (await q(`insert into users (username, display_name, password_hash, role_id, active) values ($1, $2, 'x', $3, $4) returning id`, [username, displayName, roleId, active])).rows[0].id as string;
const input = (receiverUserId: unknown, extra: Record<string, unknown> = {}) =>
  tickets.checkTicketInput({ client: "عميل", location: "العزيزية", description: "المصعد متوقف", priority: "high", reporterPhone: "", receiverUserId, ...extra } as never);

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  await useDefaultTenant(setup);
  await inDefaultTenant(async () => {
  db = await import("../lib/db");
  tickets = await import("../lib/tickets-db");
  const adminRole = (await q(`select id from roles where is_admin limit 1`)).rows[0].id;
  viewerRole = (await q(`insert into roles (name, permissions) values ('اختبار: متابع بلاغات', '{tickets.view}') returning id`)).rows[0].id;
  plainRole = (await q(`insert into roles (name, permissions) values ('اختبار: مشتريات فقط', '{purchases.view}') returning id`)).rows[0].id;
  admin = await user("boss", "المدير", adminRole);
  viewer = await user("sara", "سارة", viewerRole);
  noPerm = await user("acct", "محاسب", plainRole);
  inactive = await user("gone", "سابق", viewerRole, false);
  });
});
after(async () => { await setup.end(); await db?.endPool(); });

test("a fresh install seeds no receiver names: options are exactly the active users who follow tickets (or admins)", async () => {
  assert.equal(Number((await q(`select count(*) n from tickets`)).rows[0].n), 0);
  const opts = await tickets.receiverOptions();
  assert.deepEqual(opts.map((o) => o.id).sort(), [admin, viewer].sort());
  for (const legacy of ["مصطفى", "باسل", "الباشا", "بشار"]) assert.ok(!opts.some((o) => o.name === legacy));
  // a user without a display name is listed by username
  const blank = await user("nodisplay", "", viewerRole);
  assert.equal((await tickets.receiverOptions()).find((o) => o.id === blank)?.name, "nodisplay");
  await q(`update users set active = false where id = $1`, [blank]);
});

test("the default receiver is the logged-in user when eligible, otherwise the first option", () => {
  const opts = [{ id: "a", name: "أ" }, { id: "b", name: "ب" }];
  assert.equal(defaultReceiverId(opts, "b"), "b");
  assert.equal(defaultReceiverId(opts, "outsider"), "a");
  assert.equal(defaultReceiverId([], "b"), "");
});

test("receiverUserId is required and must be an active user who follows tickets", async () => {
  assert.throws(() => input(undefined), { status: 400 });
  assert.throws(() => input(""), { status: 400 });
  assert.throws(() => input("مصطفى"), { status: 400 }, "a free-text name is no longer accepted");
  for (const id of [noPerm, inactive, randomUUID()])
    await assert.rejects(tickets.createTicket(input(id), admin), { status: 400 });
  assert.equal(Number((await q(`select count(*) n from tickets`)).rows[0].n), 0);
});

test("the server writes the name snapshot from the user; a client-sent name is ignored", async () => {
  const t = await tickets.createTicket(input(viewer, { receiver: "مزوَّر" }), admin);
  assert.deepEqual([t.receiver, t.receiverUserId], ["سارة", viewer]);
  assert.equal((await q(`select receiver from tickets where id = $1`, [t.id])).rows[0].receiver, "سارة");
  // admins are eligible too
  assert.equal((await tickets.createTicket(input(admin), viewer)).receiver, "المدير");
});

test("a renamed receiver shows the new name; a deleted one falls back to the snapshot", async () => {
  const temp = await user("temp", "خالد", viewerRole);
  const t = await tickets.createTicket(input(temp), admin);
  await q(`update users set display_name = 'خالد العتيبي' where id = $1`, [temp]);
  const renamed = (await tickets.listTickets()).find((x) => x.id === t.id)!;
  assert.deepEqual([renamed.receiver, renamed.receiverUserId], ["خالد العتيبي", temp]);
  assert.equal((await q(`select receiver from tickets where id = $1`, [t.id])).rows[0].receiver, "خالد", "snapshot unchanged");
  await q(`delete from users where id = $1`, [temp]);
  const orphan = (await tickets.listTickets()).find((x) => x.id === t.id)!;
  assert.deepEqual([orphan.receiver, orphan.receiverUserId], ["خالد", null]);
});

