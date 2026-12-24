import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { pool, withTx } from "./db";
import { reconcileContractElevators } from "./assets";
import { nameKey, readImportFile, type ImportRow, type PaidSpec, type RowError } from "./contract-import-format";
import { billableOf } from "./tracking-labels";

/**
 * استيراد العقود القديمة من CSV:
 *  - العميل والمندوب يُطابَقان بالاسم بعد التوحيد (nameKey)، ويُنشأ غير الموجود مرة واحدة لكل اسم في الملف.
 *  - العقد يُدرج معتمداً برقمه الأصلي (لا يُمنح رقماً جديداً)، ورقم موجود مسبقاً يُتخطّى فيصلح إعادة رفع الملف نفسه.
 *  - الرقم بصيغة الترقيم الحالية (24-0015) أو السابقة (ELEV-2024-0015) يرفع عدّاد سنته، فلا يتكرر مع عقد يُنشأ لاحقاً.
 *  - كل شيء في معاملة واحدة: خطأ في أي سطر = لا شيء يُحفظ.
 */
export type ImportSummary = {
  rows: number;                         // أسطر العقود الصالحة في الملف
  imported: number;                     // المستورد فعلاً (أو الذي سيُستورد في المعاينة)
  skipped: { line: number; serial: string }[];   // رقمه موجود مسبقاً
  newClients: string[]; newAgents: string[];
  errors: RowError[]; missing: string[];
  /** عقود استُوردت لكن مصاعدها تحتاج اختياراً (مبنى فيه مصاعد أكثر من عددها…): في قائمة المراجعة */
  elevatorReview?: { serial: string; message: string }[];
};

type Plan = ImportSummary & { todo: ImportRow[]; clientIds: Map<string, string>; agentIds: Map<string, string> };

const CONTRACT_TITLE = "عقد صيانة مصاعد سنوي";
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** أقدم سجل لكل مفتاح اسم (لو تكرر الاسم نفسه بتهجئتين قديماً، يُربط بالأقدم) */
async function nameIndex(q: PoolClient | typeof pool, table: "clients" | "agents") {
  const { rows } = await q.query<{ id: string; name: string }>(`select id, name from ${table} order by created_at, id`);
  const m = new Map<string, string>();
  for (const r of rows) { const k = nameKey(r.name); if (k && !m.has(k)) m.set(k, r.id); }
  return m;
}

async function plan(q: PoolClient | typeof pool, text: string, canCreateAgents: boolean): Promise<Plan> {
  const { rows, errors, missing } = readImportFile(text);
  const empty = { rows: 0, imported: 0, skipped: [], newClients: [], newAgents: [], todo: [], clientIds: new Map(), agentIds: new Map() };
  // رأس ناقص، أو لا سطر صالح: الأخطاء وحدها (أو «لا توجد عقود» إن كان الملف رأساً فقط)
  if (missing.length || rows.length === 0) return { ...empty, errors: errors.length || missing.length ? errors : [{ line: 2, message: "لا توجد عقود في الملف" }], missing };

  const [clientIds, agentIds, existing] = await Promise.all([
    nameIndex(q, "clients"), nameIndex(q, "agents"),
    q.query<{ serial_number: string }>(`select serial_number from documents where lower(serial_number) = any($1::text[])`, [rows.map((r) => r.serial.toLowerCase())]),
  ]);
  const taken = new Set(existing.rows.map((r) => r.serial_number.toLowerCase()));
  const skipped = rows.filter((r) => taken.has(r.serial.toLowerCase())).map((r) => ({ line: r.line, serial: r.serial }));
  const todo = rows.filter((r) => !taken.has(r.serial.toLowerCase()));

  // الجديد: أول تهجئة في الملف هي التي تُحفظ
  const newClients = new Map<string, string>(), newAgents = new Map<string, string>();
  for (const r of todo) {
    const ck = nameKey(r.client);
    if (!clientIds.has(ck) && !newClients.has(ck)) newClients.set(ck, r.client);
    if (r.agent) {
      const ak = nameKey(r.agent);
      if (!agentIds.has(ak) && !newAgents.has(ak)) {
        if (canCreateAgents) newAgents.set(ak, r.agent);
        else errors.push({ line: r.line, message: `المندوب «${r.agent}» غير موجود، وإضافة المناديب تتطلب صلاحية إدارة المناديب` });
      }
    }
  }
  errors.sort((a, b) => a.line - b.line);
  return { rows: rows.length, imported: todo.length, skipped, newClients: [...newClients.values()], newAgents: [...newAgents.values()], errors, missing, todo, clientIds, agentIds };
}

/** المسدَّد شامل الضريبة لعقد مستورد: لا يتجاوز المستحق (الفحص المسبق بنسبة الضريبة الافتراضية، وهنا بنسبة المنشأة) */
export function importedPaid(p: PaidSpec, billable: number): number {
  const v = p.kind === "full" ? billable : p.kind === "amount" ? p.value : p.kind === "percent" ? (billable * p.value) / 100 : 0;
  return Math.min(billable, Math.round(v * 100) / 100);
}

const strip = (p: Plan): ImportSummary => ({ rows: p.rows, imported: p.imported, skipped: p.skipped, newClients: p.newClients, newAgents: p.newAgents, errors: p.errors, missing: p.missing });

/** معاينة بلا حفظ: ما سيُستورد وما سيُنشأ والأخطاء */
export async function previewImport(text: string, canCreateAgents: boolean): Promise<ImportSummary> {
  return strip(await plan(pool, text, canCreateAgents));
}

/** الاستيراد الفعلي. يعيد الملخص؛ إن وُجدت أخطاء لا يُحفظ شيء (imported = 0) */
export async function commitImport(text: string, canCreateAgents: boolean, by: string): Promise<ImportSummary> {
  const result = await withTx(async (c) => {
    // استيرادان متزامنان قد يُنشئان العميل نفسه مرتين
    await c.query(`select pg_advisory_xact_lock(20261018, 1)`);
    const p = await plan(c, text, canCreateAgents);
    if (p.errors.length || p.missing.length || p.todo.length === 0) return { ...strip(p), imported: 0 };

    // 1) العملاء والمناديب الجدد دفعة واحدة لكل جدول
    if (p.newClients.length) {
      const { rows } = await c.query<{ id: string; name: string }>(`insert into clients (name) select unnest($1::text[]) returning id, name`, [p.newClients]);
      for (const r of rows) p.clientIds.set(nameKey(r.name), r.id);
    }
    if (p.newAgents.length) {
      const { rows } = await c.query<{ id: string; name: string }>(`insert into agents (name) select unnest($1::text[]) returning id, name`, [p.newAgents]);
      for (const r of rows) p.agentIds.set(nameKey(r.name), r.id);
    }

    // 2) العقود معتمدة برقمها الأصلي
    const s = (await c.query(`select serial_prefixes, vat_rate from company_settings where id = 1`)).rows[0];
    const prefix: string = s?.serial_prefixes?.contract ?? "ELEV";
    const ours = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-(\\d{4})-(\\d+)(?:-R\\d+)?$`, "i");
    const short = /^(\d{2})-(\d{4,})(?:-R\d+)?$/i;
    const docs = p.todo.map((r) => {
      const m = ours.exec(r.serial), n = m ? null : short.exec(r.serial);
      const year = m ? Number(m[1]) : n ? 2000 + Number(n[1]) : Number(r.start.slice(0, 4));
      const seq = m ? Number(m[2]) : n ? Number(n[2]) : null;
      return {
        id: randomUUID(), r, base: m || n ? r.serial.replace(/-R\d+$/i, "") : r.serial, year, seq,
        meta: {
          elevatorsCount: r.elevators, pricePerElevator: round2(r.value / r.elevators), startDate: r.start, endDate: r.end, imported: true,
          // بيانات المصعد في حقول منشئ العقود نفسها؛ الفارغ لا يُكتب. الأدوار نص كما يحفظها المنشئ (والزيارات تقرأها من هنا)
          ...Object.fromEntries(Object.entries({ elevatorType: r.elevatorType, capacity: r.capacity, doorType: r.doorType, doorSize: r.doorSize }).filter(([, v]) => v)),
          ...(r.floors !== null ? { attachments: { floors: String(r.floors) } } : {}),
        },
      };
    });
    await c.query(
      `insert into documents (id, root_id, doc_type, status, client_id, title, project_location, meta, issue_date, vat_rate,
                              subtotal, vat_amount, total, serial_base, serial_number, serial_year, serial_seq, created_by, confirmed_at)
       select x.id, x.id, 'contract', 'confirmed', x.client_id, $10, nullif(x.loc, ''), x.meta::jsonb, x.issue::date, $11,
              x.total, 0, x.total, x.base, x.serial, x.year, x.seq, $12, now()
         from unnest($1::uuid[], $2::uuid[], $3::text[], $4::text[], $5::text[], $6::numeric[], $7::text[], $8::text[], $9::int[], $13::int[])
              as x(id, client_id, loc, meta, issue, total, base, serial, year, seq)`,
      [docs.map((d) => d.id), docs.map((d) => p.clientIds.get(nameKey(d.r.client))), docs.map((d) => d.r.location), docs.map((d) => JSON.stringify(d.meta)),
       docs.map((d) => d.r.start), docs.map((d) => d.r.value), docs.map((d) => d.base), docs.map((d) => d.r.serial), docs.map((d) => d.year),
       CONTRACT_TITLE, Number(s?.vat_rate ?? 15), by, docs.map((d) => d.seq)],
    );

    // 3) مبنى كل عقد ومصاعده تحت عميله ومربوطة به (كالاعتماد؛ الاستيراد يُدرج العقود معتمدة مباشرة)
    // لا يُرفض الاستيراد كله لعقد واحد يحتاج اختيار مصاعده: يُسجَّل للمراجعة ويُذكر في الملخص
    const elevatorReview: { serial: string; message: string }[] = [];
    for (const d of docs) {
      const r = await reconcileContractElevators(d.id, c, "lenient");
      if (r.status === "review") elevatorReview.push({ serial: d.r.serial, message: r.message });
    }

    // 4) حالة العقد، والمسدَّد منه خارج النظام (رصيد افتتاحي شامل الضريبة، ترحيل 058)، والمندوب بنسبته (0 افتراضياً)
    const rate = Number(s?.vat_rate ?? 15);
    await c.query(
      `insert into contract_tracking (root_id, state, opening_paid, opening_note, opening_set_by, opening_set_at)
       select x.root, x.state, x.paid, case when x.paid > 0 then 'رصيد افتتاحي من ملف الاستيراد' else '' end, case when x.paid > 0 then $4::uuid end,
              case when x.paid > 0 then now() end
         from unnest($1::uuid[], $2::text[], $3::numeric[]) as x(root, state, paid)`,
      [docs.map((d) => d.id), docs.map((d) => d.r.state), docs.map((d) => importedPaid(d.r.payment, billableOf(d.r.value, rate))), by],
    );
    const withAgent = docs.filter((d) => d.r.agent);
    if (withAgent.length) await c.query(
      `insert into commissions (root_id, agent_id, percent, note) select x.root, x.agent, x.pct, 'مستورد من ملف' from unnest($1::uuid[], $2::uuid[], $3::numeric[]) as x(root, agent, pct)`,
      [withAgent.map((d) => d.id), withAgent.map((d) => p.agentIds.get(nameKey(d.r.agent))), withAgent.map((d) => d.r.percent)],
    );

    // 5) عدّاد الترقيم: أكبر رقم مستورد لكل سنة بصيغتنا
    const maxSeq = new Map<number, number>();
    for (const d of docs) if (d.seq !== null) maxSeq.set(d.year, Math.max(maxSeq.get(d.year) ?? 0, d.seq));
    if (maxSeq.size) await c.query(
      `insert into serial_counters (doc_type, year, last_value) select 'contract', y, v from unnest($1::int[], $2::int[]) as x(y, v)
       on conflict (tenant_id, doc_type, year) do update set last_value = greatest(serial_counters.last_value, excluded.last_value)`,
      [[...maxSeq.keys()], [...maxSeq.values()]],
    );
    return { ...strip(p), elevatorReview };
  });
  // الزيارات الدورية للعقود الفعّالة السارية (كما بعد اعتماد أي عقد)
  if (result.imported > 0) await pool.query("select generate_monthly_visits()");
  return result;
}
