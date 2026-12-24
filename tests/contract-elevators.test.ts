import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Pool } from "pg";

// This suite rebuilds ONLY an explicitly supplied, dedicated test database.
const url = process.env.CONTRACT_ELEVATORS_TEST_DATABASE_URL;
if (!url || !/^elevator_elevators_test_[a-z0-9_]+$/.test(new URL(url).pathname.slice(1)))
  throw new Error("Set CONTRACT_ELEVATORS_TEST_DATABASE_URL to a dedicated elevator_elevators_test_* database; its schema will be reset.");
process.env.DATABASE_URL = url;

let db: typeof import("../lib/db");
let assets: typeof import("../lib/assets");
let documents: typeof import("../lib/documents");
let visits: typeof import("../lib/visits");
let details: typeof import("../lib/elevator-details");
let importer: typeof import("../lib/contract-import");
let tracking: typeof import("../lib/tracking");
type SessionUser = import("../lib/permissions").SessionUser;
type DocumentInput = import("../lib/schemas").DocumentInput;

const setup = new Pool({ connectionString: url });
setup.on("connect", (c) => { c.on("notice", () => {}); });
let userId: string, me: SessionUser;
let n = 0;

before(async () => {
  await setup.query("drop schema public cascade; create schema public");
  await setup.query(readFileSync("db/schema.sql", "utf8"));
  // fresh installs start with a blank company row (migration 061); confirming documents needs a complete identity
  await setup.query(`update company_settings set company_name = 'منشأة اختبار', tax_legal_name = 'منشأة اختبار', vat_number = '300000000000003', cr_number = '1010000000' where id = 1`);
  db = await import("../lib/db");
  assets = await import("../lib/assets");
  documents = await import("../lib/documents");
  visits = await import("../lib/visits");
  details = await import("../lib/elevator-details");
  importer = await import("../lib/contract-import");
  tracking = await import("../lib/tracking");
  const role = (await db.pool.query(`select id, name from roles where is_admin limit 1`)).rows[0];
  userId = (await db.pool.query(`insert into users (username, display_name, password_hash, role_id) values ('boss','boss','x',$1) returning id`, [role.id])).rows[0].id;
  me = { id: userId, username: "boss", displayName: "boss", roleId: role.id, roleName: role.name, isAdmin: true, permissions: [] };
});
after(async () => { await setup.end(); await db?.pool.end(); });

/* ---------- helpers: the real document lifecycle ---------- */
const q = (sql: string, p: unknown[] = []) => db.pool.query(sql, p);
const newClient = async () => (await q(`insert into clients (name) values ($1) returning id`, [`عميل ${++n}`])).rows[0].id as string;
async function draft(clientId: string, count: number, location = "", label = ""): Promise<string> {
  return documents.saveDraft({
    docType: "contract", title: "عقد صيانة", projectLocation: location, internalName: label, issueDate: "2026-01-01", vatRate: 15,
    client: { id: clientId, name: "عميل" },
    meta: { elevatorsCount: count, pricePerElevator: 1000, startDate: "2026-01-01", endDate: "2099-12-31" },
    items: [], clauses: [{ kind: "text", body: "بند" }],
  } as DocumentInput, userId);
}
async function reviseTo(confirmedId: string, count: number): Promise<string> {
  const id = await documents.createRevision(confirmedId);
  const loaded = await documents.loadDocument(id);
  const { settings, status, serialNumber, revision, ...initial } = loaded!;
  void settings; void status; void serialNumber; void revision;
  await documents.saveDraft({ ...(initial as DocumentInput), id, meta: { ...initial.meta, elevatorsCount: count } }, userId);
  return id;
}
async function editDraftCount(draftId: string, count: number) {
  const loaded = await documents.loadDocument(draftId);
  const { settings, status, serialNumber, revision, ...initial } = loaded!;
  void settings; void status; void serialNumber; void revision;
  await documents.saveDraft({ ...(initial as DocumentInput), id: draftId, meta: { ...initial.meta, elevatorsCount: count } }, userId);
}
const linked = async (root: string) => (await q(
  `select e.id, e.name_or_number as name, e.needs_details, b.name as building from contract_elevators_link l join elevators e on e.id = l.elevator_id
     join buildings b on b.id = e.building_id where l.contract_root_id = $1 order by ${assets.ELEVATOR_ORDER}`, [root])).rows;
const status = async (root: string) => (await q(`select typed, linked, agreement from contract_elevator_status where root_id = $1`, [root])).rows[0];
const reviews = async (root: string) => (await q(`select kind from elevator_reconciliation where contract_root_id = $1 and resolved_at is null order by kind`, [root])).rows.map((r) => r.kind);
const building = async (clientId: string, name: string, elevators: number) => {
  const b = (await q(`insert into buildings (client_id, name) values ($1, $2) returning id`, [clientId, name])).rows[0].id as string;
  const ids: string[] = [];
  for (let i = 1; i <= elevators; i++) ids.push((await q(`insert into elevators (building_id, name_or_number) values ($1, $2) returning id`, [b, `قائم ${i}`])).rows[0].id);
  return { id: b, ids };
};

/* 1 */
test("confirm seeds exactly the contract count: placeholders (needs_details) in the contract's building", async () => {
  const c = await newClient();
  const root = await draft(c, 3, "العزيزية", "برج النور");
  await documents.confirmDocument(root);
  const l = await linked(root);
  assert.equal(l.length, 3);
  assert.ok(l.every((e) => e.needs_details), "auto-created elevators are flagged");
  assert.deepEqual([...new Set(l.map((e) => e.building))], ["العزيزية"]);
  assert.deepEqual(await status(root), { typed: 3, linked: 3, agreement: "equal" });
});

/* 2 */
test("revision 3 → 4 tops up one placeholder in the same building; the original three stay", async () => {
  const c = await newClient();
  const root = await draft(c, 3, "النسيم");
  await documents.confirmDocument(root);
  const before = (await linked(root)).map((e) => e.id);
  const rev = await reviseTo(root, 4);
  await documents.confirmDocument(rev);
  const after = await linked(root);
  assert.equal(after.length, 4);
  assert.deepEqual(after.slice(0, 3).map((e) => e.id), before);
  assert.ok(after[3].needs_details);
});

/* 3 */
test("revision 3 → 2 is refused (409, no guessing) until exactly two elevators are picked; then it confirms", async () => {
  const c = await newClient();
  const root = await draft(c, 3, "الشوقية");
  await documents.confirmDocument(root);
  const [a, b, cc] = (await linked(root)).map((e) => e.id);
  const rev = await reviseTo(root, 2);
  await assert.rejects(documents.confirmDocument(rev), (e: { status?: number; message?: string }) => e.status === 409 && /اختر مصعدان من «المصاعد المشمولة»/.test(e.message ?? ""));
  assert.equal((await q(`select status from documents where id = $1`, [rev])).rows[0].status, "draft", "refused confirm rolled back");
  assert.equal((await linked(root)).length, 3, "nothing unlinked automatically");
  await assert.rejects(assets.setContractElevators(root, [a]), { status: 400 });       // must be exactly the draft's count
  await assets.setContractElevators(root, [a, cc], userId);
  await documents.confirmDocument(rev);
  assert.deepEqual((await linked(root)).map((e) => e.id), [a, cc]);
  assert.deepEqual(await status(root), { typed: 2, linked: 2, agreement: "equal" });
  void b;
});

/* 4 */
test("renewal with a different count reconciles: 2 → 3 tops up, 3 → 2 asks for a pick", async () => {
  const c = await newClient();
  const root = await draft(c, 2, "الرصيفة");
  await documents.confirmDocument(root);
  const orig = (await linked(root)).map((e) => e.id);
  const up = (await documents.renewContract(root, userId)).id;
  await editDraftCount(up, 3);
  await documents.confirmDocument(up);
  const upLinks = await linked(up);
  assert.equal(upLinks.length, 3);
  assert.deepEqual(upLinks.slice(0, 2).map((e) => e.id), orig, "the renewal keeps the original elevators");

  const root2 = await draft(c, 3, "الزاهر");
  await documents.confirmDocument(root2);
  const down = (await documents.renewContract(root2, userId)).id;
  await editDraftCount(down, 2);
  await assert.rejects(documents.confirmDocument(down), { status: 409 });
  const keep = (await linked(down)).slice(1).map((e) => e.id);
  await assets.setContractElevators(down, keep, userId);
  await documents.confirmDocument(down);
  assert.deepEqual((await linked(down)).map((e) => e.id), keep);
});

/* 5 */
test("a contract with no location gets a building named «موقع العقد <serial>» with real linked elevators", async () => {
  const c = await newClient();
  const root = await draft(c, 2);
  const { serialNumber } = await documents.confirmDocument(root);
  const l = await linked(root);
  assert.equal(l.length, 2);
  assert.equal(l[0].building, `موقع العقد ${serialNumber}`);
});

/* 6 */
test("relink must keep the count; a same-size swap is allowed and closes open agreement reviews", async () => {
  const c = await newClient();
  const b = await building(c, "العوالي", 0);
  const root = await draft(c, 2, "العوالي");
  await documents.confirmDocument(root);
  const [x, y] = (await linked(root)).map((e) => e.id);
  const z = (await q(`insert into elevators (building_id, name_or_number) values ($1, 'جديد') returning id`, [b.id])).rows[0].id;
  await q(`insert into elevator_reconciliation (contract_root_id, kind, typed, linked) values ($1, 'more_linked', 2, 3)`, [root]);
  await assert.rejects(assets.setContractElevators(root, [x]), { status: 400 });
  await assert.rejects(assets.setContractElevators(root, [x, y, z]), { status: 400 });
  const other = await newClient();
  const foreign = (await building(other, "غريب", 1)).ids[0];
  await assert.rejects(assets.setContractElevators(root, [x, foreign]), { status: 400 });
  assert.equal(await assets.setContractElevators(root, [x, z], userId), 2);
  assert.deepEqual(await reviews(root), [], "review closed when agreement is restored");
  assert.deepEqual((await linked(root)).map((e) => e.id).sort(), [x, z].sort());
  void y;
});

/* 7 */
test("legacy backfill (059 on a pre-059 database): none, fewer, more, ambiguous, building-has-more; visits & templates", async () => {
  const c = await newClient();
  // pre-059 confirmed contracts, created directly (as old versions of the app left them)
  const legacy = async (count: number, location: string) => {
    const id = (await q(`insert into documents (root_id, doc_type, status, client_id, title, project_location, meta, subtotal, total, serial_number)
      values (gen_random_uuid(), 'contract', 'draft', $1, 'قديم', $2, $3, 1000, 1000, $4) returning id`,
      [c, location, JSON.stringify({ elevatorsCount: count, startDate: "2026-01-01", endDate: "2099-12-31" }), `L-${++n}`])).rows[0].id as string;
    await q(`update documents set root_id = id where id = $1`, [id]);
    await q(`update documents set status = 'confirmed', confirmed_at = now() where id = $1`, [id]);
    return id;
  };
  const link = (root: string, ids: string[]) => q(`insert into contract_elevators_link (contract_root_id, elevator_id) select $1, unnest($2::uuid[])`, [root, ids]);

  const none = await legacy(2, "حي قديم 1");                                    // nothing linked → seed
  const fewerB = await building(c, "حي قديم 2", 1);
  const fewer = await legacy(3, "حي قديم 2"); await link(fewer, fewerB.ids);     // 1 of 3, single building → top up 2
  const moreB = await building(c, "حي قديم 3", 3);
  const more = await legacy(2, "حي قديم 3"); await link(more, moreB.ids);        // 3 of 2 → review
  const m1 = await building(c, "حي قديم 4", 1), m2 = await building(c, "حي قديم 5", 1);
  const multi = await legacy(3, "حي قديم 4"); await link(multi, [...m1.ids, ...m2.ids]); // 2 of 3 in two buildings → review
  const bigB = await building(c, "حي قديم 6", 4);
  const big = await legacy(2, "حي قديم 6");                                      // nothing linked, building has 4 > 2 → review
  const auto = await building(c, "حي قديم 7", 0);
  const autoE = (await q(`insert into elevators (building_id, name_or_number) values ($1, 'مصعد 1') returning id`, [auto.id])).rows[0].id;

  // visits: one matching the linked count after seeding (→ ids), one mismatched (→ positional review)
  await q(`insert into monthly_visits (contract_root_id, service_month, original_date, scheduled_date, site_name, floors, elevators_count, checklist, status, completed_at)
           values ($1, '2025-12-01', '2025-12-04', '2025-12-04', 's', '', 2, $2, 'completed_clear', now()),
                  ($3, '2025-12-01', '2025-12-04', '2025-12-04', 's', '', 1, $4, 'completed_clear', now())`,
    [none, JSON.stringify([{ number: 1, title: "1", checks: [{ id: "a", label: "x", state: "ok", note: "" }] }, { number: 2, title: "2", checks: [{ id: "a", label: "x", state: "issue", note: "n" }] }]),
     more, JSON.stringify([{ number: 1, title: "1", checks: [{ id: "a", label: "x", state: "ok", note: "" }] }])]);
  await q(`insert into visit_checklist_templates (contract_root_id, elevator_no, title, checks) values ($1, 2, 'قالب', '[]')`, [none]);

  await q(`delete from data_migrations where name = '059_contract_elevators'`);
  await q(`update elevators set needs_details = false`);
  await q(readFileSync("db/migrations/059_contract_elevators.sql", "utf8"));

  assert.deepEqual(await status(none), { typed: 2, linked: 2, agreement: "equal" });
  assert.ok((await linked(none)).every((e) => e.needs_details));
  assert.deepEqual(await status(fewer), { typed: 3, linked: 3, agreement: "equal" });
  assert.equal((await linked(fewer))[0].id, fewerB.ids[0], "existing link kept, two placeholders added");
  assert.deepEqual(await reviews(more), ["more_linked", "visit_history_positional"]);
  assert.equal((await status(more)).linked, 3, "never unlinked automatically");
  assert.deepEqual(await reviews(multi), ["multi_building"]);
  assert.deepEqual(await reviews(big), ["building_has_more"]);
  assert.equal((await status(big)).linked, 0);
  assert.ok((await q(`select needs_details from elevators where id = $1`, [autoE])).rows[0].needs_details, "old auto-named «مصعد N» flagged");
  // visit converted by position (counts matched after seeding): elevatorId on each item, snapshot filled
  const ids = (await linked(none)).map((e) => e.id);
  const v = (await q(`select elevator_ids, checklist from monthly_visits where contract_root_id = $1`, [none])).rows[0];
  assert.deepEqual(v.elevator_ids, ids);
  assert.deepEqual(v.checklist.map((x: { elevatorId: string }) => x.elevatorId), ids);
  const t = (await q(`select elevator_id from visit_checklist_templates where contract_root_id = $1`, [none])).rows[0];
  assert.equal(t.elevator_id, ids[1]);
  // the mismatched visit keeps its positional history (no ids)
  assert.deepEqual((await q(`select elevator_ids from monthly_visits where contract_root_id = $1`, [more])).rows[0].elevator_ids, []);
  void bigB; void moreB;
});

/* 8 */
test("generated visits snapshot the linked elevators; checklist items carry elevatorId; placeholders never block finishing", async () => {
  const c = await newClient();
  const root = await draft(c, 3, "الملاوي");
  await documents.confirmDocument(root);
  const ids = (await linked(root)).map((e) => e.id);
  const v = (await q(`select id, elevator_ids, elevators_count from monthly_visits where contract_root_id = $1 order by scheduled_date limit 1`, [root])).rows[0];
  assert.deepEqual([v.elevator_ids, v.elevators_count], [ids, 3]);
  await q(`update monthly_visits set scheduled_date = current_date - 1 where id = $1`, [v.id]);
  const d = await visits.getVisit(v.id);
  assert.deepEqual(d.visit.checklist.map((x) => x.elevatorId), ids);
  assert.deepEqual(d.elevators.map((e) => [e.id, e.needsDetails]), ids.map((id) => [id, true]));
  const checklist = d.visit.checklist.map((e) => ({ ...e, checks: e.checks.map((x) => ({ ...x, state: "ok" as const })) }));
  await visits.updateVisit(v.id, { action: "finish", version: d.visit.version, checklist, status: "completed_clear", notes: "" }, userId);
  assert.equal((await q(`select status from monthly_visits where id = $1`, [v.id])).rows[0].status, "completed_clear");
  // filling a placeholder's details clears the flag
  await assets.fillElevatorDetails(ids[0], { plateSerial: "KONE-4512", type: "ركاب", floors: 6 });
  const e = (await q(`select plate_serial, type, floors, needs_details from elevators where id = $1`, [ids[0]])).rows[0];
  assert.deepEqual(e, { plate_serial: "KONE-4512", type: "ركاب", floors: 6, needs_details: false });
});

/* 9 */
test("per-elevator history survives relinking and reordering (results follow the elevator id, not its position)", async () => {
  const c = await newClient();
  const b = await building(c, "الهجرة", 0);
  const make = async (name: string) => (await q(`insert into elevators (building_id, name_or_number) values ($1, $2) returning id`, [b.id, name])).rows[0].id as string;
  const Z = await make("Z");                 // created first: lowest serial, sorts first once linked
  const A = await make("A"), B = await make("B");
  const root = await draft(c, 2, "الهجرة");
  await assets.setContractElevators(root, [A, B], userId);          // picked on the draft (building has 3 > 2)
  await documents.confirmDocument(root);
  const v = (await q(`select id from monthly_visits where contract_root_id = $1 order by scheduled_date limit 1`, [root])).rows[0];
  await q(`update monthly_visits set scheduled_date = current_date - 1 where id = $1`, [v.id]);
  const d = await visits.getVisit(v.id);
  assert.deepEqual(d.visit.checklist.map((x) => x.elevatorId), [A, B]);
  // A has one issue, B is clear; also save A's template
  const checklist = d.visit.checklist.map((e) => ({ ...e, checks: e.checks.map((x, i) => ({ ...x, state: (e.elevatorId === A && i === 0 ? "issue" : "ok") as "issue" | "ok", note: e.elevatorId === A && i === 0 ? "صوت" : "" })) }));
  checklist[0].title = "قالب A";
  await visits.updateVisit(v.id, { action: "save", version: d.visit.version, checklist, saveTemplate: true, notes: "" }, userId);
  const d2 = await visits.getVisit(v.id);
  await visits.updateVisit(v.id, { action: "finish", version: d2.visit.version, checklist, status: "completed_notes", notes: "" }, userId);

  // relink to [Z, A]: Z sorts first, so A moves from position 1 to position 2 (where B's old result sits)
  await assets.setContractElevators(root, [Z, A], userId);
  const hA = await details.elevatorDetails(A, root, me);
  const own = hA.visits!.find((x) => x.id === v.id);
  assert.equal(own?.issues, 1, "A keeps its own result (a positional lookup would have returned B's 0)");
  const hZ = await details.elevatorDetails(Z, root, me);
  assert.equal(hZ.visits!.some((x) => x.id === v.id), false, "Z was not part of that visit");
  // scheduled, untouched visits follow the new links; A's template follows A to its new position
  const next = (await q(`select id, elevator_ids from monthly_visits where contract_root_id = $1 and status = 'scheduled' order by scheduled_date limit 1`, [root])).rows[0];
  assert.deepEqual(next.elevator_ids, [Z, A]);
  const nd = await visits.getVisit(next.id);
  assert.equal(nd.visit.checklist.find((x) => x.elevatorId === A)?.title, "قالب A");
});

/* 10 */
test("CSV import: no location → fallback building; a building with too many elevators → reported for review, not guessed", async () => {
  const c = await newClient();
  const name = (await q(`select name from clients where id = $1`, [c])).rows[0].name;
  await building(c, "حي المسفلة", 5);
  const csv = ["اسم العميل,رقم العقد,القيمة,تاريخ البداية,تاريخ النهاية,عدد المصاعد,الموقع",
    `${name},25-0701,2000,2026-01-01,2099-12-31,2,`,
    `${name},25-0702,2000,2026-01-01,2099-12-31,2,حي المسفلة`].join("\n");
  const r = await importer.commitImport(csv, true, userId);
  assert.equal(r.imported, 2, JSON.stringify(r.errors));
  assert.deepEqual(r.elevatorReview?.map((x) => x.serial), ["25-0702"]);
  const root = async (serial: string) => (await q(`select root_id from documents where serial_number = $1`, [serial])).rows[0].root_id;
  const noLoc = await linked(await root("25-0701"));
  assert.deepEqual([noLoc.length, noLoc[0].building], [2, "موقع العقد 25-0701"]);
  assert.deepEqual(await reviews(await root("25-0702")), ["building_has_more"]);
  assert.equal((await status(await root("25-0702"))).linked, 0);
});

/* 11 */
test("billable elevators = distinct elevators linked to active confirmed contracts", async () => {
  const expected = async () => Number((await q(
    `select count(distinct l.elevator_id) n from contract_elevators_link l
      join contract_elevator_status s on s.root_id = l.contract_root_id where s.state = 'active'`)).rows[0].n);
  const before = await assets.activeElevatorCount();
  assert.equal(before, await expected());
  const c = await newClient();
  const root = await draft(c, 4, "الخالدية");
  await documents.confirmDocument(root);
  assert.equal(await assets.activeElevatorCount(), before + 4);
  await tracking.setTracking(root, { state: "cancelled" });
  assert.equal(await assets.activeElevatorCount(), before);
});
