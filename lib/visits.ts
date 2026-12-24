import { pool, withTx } from "./db";
import { ELEVATOR_ORDER } from "./assets";
import { HttpError } from "./errors";
import { todayRiyadh } from "./dates";
import { matchesAll, normalizeAr } from "./arabic-search";
import {
  DEFAULT_VISIT_CHECKS,
  skipFriday,
  visitUpdateSchema,
  type ElevatorChecklist,
  type Visit,
  type VisitDetail,
  type VisitElevator,
  type VisitContacts,
  type VisitHistory,
  type VisitSearchGroup,
  type VisitStats,
} from "./visit-types";

// الزيارة المنفّذة تبقى دائماً. المجدولة لعقد «معاملة فقط» لا تظهر في أي مكان (تعود إن أُعيدت الزيارات الدورية)
export const PERIODIC_VISIT = `(v.status <> 'scheduled' or coalesce((select requires_periodic_visits from contract_tracking where root_id = v.contract_root_id), true))`;
// الأرقام والشاشة تستبعد أيضاً المجدولة لعقد غير فعّال (التقويم يعرضها موسومة «عقد غير فعّال»)
export const LIVE_VISIT = `(v.status <> 'scheduled' or coalesce((select state = 'active' and requires_periodic_visits from contract_tracking where root_id = v.contract_root_id), true))`;

export async function generateVisits() {
  return Number(
    (await pool.query("select generate_monthly_visits() as added")).rows[0]
      .added,
  );
}

const SELECT = `select v.id, v.contract_root_id as "rootId", d.id as "contractId", d.serial_number as serial,
  nullif(btrim(coalesce(d.internal_name, qd.internal_name)), '') as "internalName",
  cl.name as "clientName",v.service_month as "serviceMonth",v.original_date as "originalDate",v.scheduled_date as date,
  v.status,v.site_name as "siteName",v.floors,v.elevators_count as "elevatorsCount",v.elevator_ids as "elevatorIds",v.checklist,v.notes,v.incomplete_reason as reason,
  v.completed_at as "completedAt",v.version,v.quote_root_id as "quoteRootId",qd.id as "quoteId",qd.serial_number as "quoteSerial",
  qt.status as "quoteState",qd.status as "quoteDocumentStatus",qt.executed_at as "executedAt",
  (d.status='confirmed' and coalesce(ct.state,'active')='active') as "contractActive",
  coalesce(nullif(d.meta->>'startDate',''),d.issue_date::text) as "startDate",
  coalesce(nullif(d.meta->>'endDate',''),(d.issue_date+interval '1 year - 1 day')::date::text) as "endDate"
 from monthly_visits v
 join lateral (select * from documents where root_id=v.contract_root_id order by (status='confirmed') desc,revision desc limit 1) d on true
 join clients cl on cl.id=d.client_id
 left join contract_tracking ct on ct.root_id=v.contract_root_id
 left join quote_tracking qt on qt.root_id=v.quote_root_id
 left join lateral (select id,serial_number,status,internal_name from documents where root_id=v.quote_root_id order by (status='confirmed') desc,revision desc limit 1) qd on true`;
type Row = Omit<Visit, "completedAt" | "executedAt"> & {
  completedAt: Date | null;
  executedAt: Date | null;
};
const map = (r: Row): Visit => ({
  ...r,
  completedAt: r.completedAt?.toISOString() ?? null,
  executedAt: r.executedAt?.toISOString() ?? null,
});

export async function listVisits(start: string, end: string): Promise<Visit[]> {
  const rows = (
    await pool.query<Row>(
      `${SELECT} where v.scheduled_date >= $1::date and v.scheduled_date < $2::date and ${PERIODIC_VISIT} order by v.scheduled_date,v.site_name`,
      [start, end],
    )
  ).rows;
  return rows.map(map);
}
export async function visitStats(): Promise<VisitStats> {
  const { rows } = await pool.query(
    `select
    count(*) filter(where scheduled_date=$1::date)::int as today,
    count(*) filter(where (completed_at at time zone 'Asia/Riyadh')::date=$1::date)::int as completed,
    count(*) filter(where scheduled_date >= $1::date and scheduled_date < date_trunc('month',$1::date)+interval '1 month' and status='scheduled')::int as remaining,
    count(*) filter(where scheduled_date >= date_trunc('month',$1::date) and ((scheduled_date < $1::date and status in ('scheduled','not_completed')) or (scheduled_date=$1::date and status='not_completed')))::int as overdue
    from monthly_visits v where ${LIVE_VISIT}`,
    [todayRiyadh()],
  );
  return rows[0];
}
export async function quickVisits(filter: string): Promise<Visit[]> {
  const conditions: Record<string, string> = {
    today: "v.scheduled_date=$1::date",
    completed: "(v.completed_at at time zone 'Asia/Riyadh')::date=$1::date",
    remaining:
      "v.scheduled_date >= $1::date and v.scheduled_date < date_trunc('month',$1::date)+interval '1 month' and v.status='scheduled'",
    overdue:
      "v.scheduled_date >= date_trunc('month',$1::date) and ((v.scheduled_date < $1::date and v.status in ('scheduled','not_completed')) or (v.scheduled_date=$1::date and v.status='not_completed'))",
  };
  if (!conditions[filter]) throw new HttpError(400, "المرشح غير صالح");
  return (
    await pool.query<Row>(
      `${SELECT} where (${conditions[filter]}) and ${LIVE_VISIT} order by v.scheduled_date,v.site_name`,
      [todayRiyadh()],
    )
  ).rows.map(map);
}
export async function getVisit(id: string): Promise<VisitDetail> {
  if (!/^[0-9a-f-]{36}$/i.test(id))
    throw new HttpError(404, "الزيارة غير موجودة");
  const row = (await pool.query<Row>(`${SELECT} where v.id=$1`, [id])).rows[0];
  if (!row) throw new HttpError(404, "الزيارة غير موجودة");
  const visit = map(row);
  // مصاعد الزيارة: لقطتها لحظة التوليد (ترحيل 059)؛ والزيارة القديمة بلا لقطة: مصاعد العقد الحالية بترتيبها الثابت (بالموضع)
  const snapshot = visit.elevatorIds ?? [];
  type ERow = { id: string; serial_number: string; name_or_number: string; type: string | null; floors: number | null; plate_serial: string; needs_details: boolean };
  const cols = "e.id, e.serial_number, e.name_or_number, e.type, e.floors, e.plate_serial, e.needs_details";
  const rows = snapshot.length
    ? (await pool.query<ERow>(`select ${cols} from elevators e where e.id = any($1::uuid[])`, [snapshot])).rows
    : (await pool.query<ERow>(`select ${cols} from contract_elevators_link l join elevators e on e.id = l.elevator_id where l.contract_root_id = $1 order by ${ELEVATOR_ORDER}`, [visit.rootId])).rows;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = snapshot.length ? snapshot.map((x) => byId.get(x)).filter((r): r is ERow => !!r) : rows;
  const elevators: VisitElevator[] = ordered.map((r) => ({
    id: r.id, serial: r.serial_number, name: r.name_or_number, type: r.type ?? "", floors: r.floors, plateSerial: r.plate_serial ?? "", needsDetails: r.needs_details,
  }));
  // رقم المصعد n في القائمة = elevatorSerials[n-1] (للزيارات القديمة بالموضع)
  const elevatorSerials = elevators.map((e) => e.serial);
  if (!visit.checklist.length) {
    const templates = (
      await pool.query<{ elevator_no: number; elevator_id: string | null; title: string; checks: { id: string; label: string }[] }>(
        "select elevator_no,elevator_id,title,checks from visit_checklist_templates where contract_root_id=$1",
        [visit.rootId],
      )
    ).rows;
    visit.checklist = Array.from({ length: visit.elevatorsCount }, (_, i) => {
      const elevatorId = snapshot[i];
      // قالب المصعد نفسه أولاً، وإلا القالب القديم بالموضع
      const template = (elevatorId ? templates.find((t) => t.elevator_id === elevatorId) : undefined)
        ?? templates.find((t) => t.elevator_id === null && t.elevator_no === i + 1);
      return {
        number: i + 1,
        ...(elevatorId ? { elevatorId } : {}),
        title: template?.title ?? (elevatorId ? byId.get(elevatorId)?.serial_number : elevatorSerials[i]) ?? `المصعد ${i + 1}`,
        checks: (
          template?.checks ??
          DEFAULT_VISIT_CHECKS.map((label, j) => ({
            id: `default-${j}`,
            label,
          }))
        ).map((c) => ({ ...c, state: "pending" as const, note: "" })),
      };
    });
  }
  const history = (
    await pool.query<VisitHistory>(
      `select id::text,action,actor_name as actor,at::text,
    before_data->>'scheduled_date' as "beforeDate",after_data->>'scheduled_date' as "afterDate",
    coalesce(after_data->>'incomplete_reason','') as reason,coalesce(after_data->>'notes','') as notes
    from visit_history where visit_id=$1 order by id desc`,
      [id],
    )
  ).rows;
  const [mapUrl, contacts] = await Promise.all([contractMapUrl(visit.rootId), visitContacts(visit.rootId)]);
  return { visit, history, elevatorSerials, elevators, mapUrl, contacts };
}

/** جهات اتصال الزيارة من أحدث مراجعة للعقد (المعتمدة أولاً): المالك أساسي، والحارس بديل */
async function visitContacts(rootId: string): Promise<VisitContacts> {
  const r = (await pool.query<Record<"hotelName" | "clientName" | "clientPhone" | "contactPerson" | "location" | "elevatorType" | "hasOwner" | "ownerName" | "guardName" | "guardPhone", string | null>>(
    `select nullif(btrim(d.internal_name), '') as "hotelName", cl.name as "clientName", cl.phone as "clientPhone", cl.contact_person as "contactPerson",
            coalesce(d.project_location, '') as location, coalesce(d.meta->>'elevatorType', '') as "elevatorType",
            coalesce(d.meta->>'hasOwner', 'false') as "hasOwner", coalesce(d.meta->>'ownerName', '') as "ownerName",
            coalesce(d.meta->>'guardName', '') as "guardName", coalesce(d.meta->>'guardPhone', '') as "guardPhone"
       from documents d join clients cl on cl.id = d.client_id
      where d.root_id = $1 order by (d.status = 'confirmed') desc, d.revision desc limit 1`, [rootId])).rows[0];
  const t = (v: string | null | undefined) => (v ?? "").trim();
  if (!r) return { hotelName: "", companyName: "", location: "", elevatorType: "", ownerName: "", ownerPhone: "", guardName: "", guardPhone: "" };
  const owner = r.hasOwner === "true" && t(r.ownerName);
  const hotel = t(r.hotelName) || t(r.clientName);
  return {
    hotelName: hotel,
    companyName: t(r.clientName) !== hotel ? t(r.clientName) : "",
    location: t(r.location), elevatorType: t(r.elevatorType),
    ownerName: owner || t(r.contactPerson) || t(r.clientName),
    // جوال الطرف الثاني (العميل/المستفيد) هو جوال التواصل مع المالك
    ownerPhone: t(r.clientPhone),
    guardName: t(r.guardName), guardPhone: t(r.guardPhone),
  };
}

/** رابط موقع العقد ($r = root_id): المحفوظ من الزيارة، ثم «رابط خرائط Google» المكتوب في العقد، ثم رابط أحدث معاينة تحوّلت إليه */
const mapUrlSql = (r: string) => `coalesce((select map_url from contract_locations where contract_root_id = ${r}),
  (select nullif(btrim(x.meta->>'googleMapsUrl'), '') from documents x where x.root_id = ${r} order by (x.status = 'confirmed') desc, x.revision desc limit 1),
  (select map_url from inspections where contract_root_id = ${r} and map_url is not null order by updated_at desc limit 1))`;
async function contractMapUrl(rootId: string): Promise<string> {
  const { rows } = await pool.query<{ url: string | null }>(`select ${mapUrlSql("$1::uuid")} as url`, [rootId]);
  return rows[0]?.url ?? "";
}

/**
 * بحث الزيارات بموقعها: اسم المبنى أو الحي أو العميل أو رقم العقد (بلا فروق الهمزات والياء).
 * لكل عقد مطابق: المتأخرة (غير المنجزة قبل اليوم) وأقرب 3 قادمة، وآخر زيارة منجزة، ورابط الموقع في الخرائط.
 */
export async function searchVisits(query: string): Promise<VisitSearchGroup[]> {
  const q = normalizeAr(query).slice(0, 100);
  if (q.length < 2) return [];
  const sites = (await pool.query<{ root: string; serial: string | null; internal: string | null; client: string; location: string; site: string }>(
    `select distinct on (v.contract_root_id) v.contract_root_id as root, d.serial_number as serial, nullif(btrim(d.internal_name), '') as internal,
            cl.name as client, coalesce(d.project_location, '') as location, coalesce(v.site_name, '') as site
       from monthly_visits v
       join lateral (select * from documents where root_id = v.contract_root_id order by (status = 'confirmed') desc, revision desc limit 1) d on true
       join clients cl on cl.id = d.client_id
      where ${LIVE_VISIT}
      order by v.contract_root_id, v.scheduled_date desc`)).rows
    .filter((x) => matchesAll(normalizeAr([x.internal, x.client, x.location, x.site, x.serial, d2(x.serial)].filter(Boolean).join(" ")), q))
    .slice(0, 20);
  if (!sites.length) return [];
  const roots = sites.map((x) => x.root);
  const today = todayRiyadh();
  const [open, done, maps] = await Promise.all([
    pool.query<Row>(`${SELECT} where v.contract_root_id = any($1::uuid[]) and v.status not like 'completed%' and ${LIVE_VISIT} order by v.scheduled_date`, [roots]),
    pool.query<Row>(`${SELECT} where v.id in (select distinct on (contract_root_id) id from monthly_visits
       where contract_root_id = any($1::uuid[]) and status like 'completed%' order by contract_root_id, scheduled_date desc, completed_at desc)`, [roots]),
    pool.query<{ root: string; url: string | null }>(`select r as root, ${mapUrlSql("r")} as url from unnest($1::uuid[]) r`, [roots]),
  ]);
  const visits = open.rows.map(map), last = done.rows.map(map);
  return sites
    .map((x) => {
      const mine = visits.filter((v) => v.rootId === x.root);
      const overdue = mine.filter((v) => v.date < today), next = mine.filter((v) => v.date >= today).slice(0, 3);
      const title = x.internal || x.client || x.site;
      return {
        rootId: x.root, serial: x.serial, title,
        subtitle: [x.internal && x.client !== x.internal ? x.client : "", x.location || x.site].filter(Boolean).join(" · "),
        mapUrl: maps.rows.find((m) => m.root === x.root)?.url ?? "",
        visits: [...overdue, ...next], lastDone: last.find((v) => v.rootId === x.root) ?? null,
      };
    })
    .sort((a, b) => (a.visits[0]?.date ?? "9999").localeCompare(b.visits[0]?.date ?? "9999"));
}
/** رقم العقد بلا بادئة السنة: «0012» يطابق C-2026-0012 */
const d2 = (serial: string | null) => serial?.split("-").pop() ?? "";

/** يحفظ رابط موقع عقد الزيارة (من موقع الجهاز في نافذة الزيارة)، فيظهر في كل زيارات العقد */
export async function setVisitLocation(visitId: string, mapUrl: string, userId: string): Promise<{ rootId: string; mapUrl: string }> {
  const v = (await pool.query<{ root: string }>(`select contract_root_id as root from monthly_visits where id = $1`, [visitId])).rows[0];
  if (!v) throw new HttpError(404, "الزيارة غير موجودة");
  await pool.query(
    `insert into contract_locations (contract_root_id, map_url, updated_by) values ($1, $2, $3)
     on conflict (contract_root_id) do update set map_url = excluded.map_url, updated_by = excluded.updated_by, updated_at = now()`,
    [v.root, mapUrl, userId]);
  return { rootId: v.root, mapUrl };
}

/** كل مصعد مرة واحدة بترتيب الزيارة؛ وللزيارة ذات اللقطة: elevatorId كل بند = مصعد موضعه (يُكمَّل إن غاب، ويُرفض إن خالف) */
function validateChecklist(list: ElevatorChecklist[], count: number, ids: string[] = []) {
  if (ids.length) {
    for (const [i, e] of list.entries()) {
      if (e.elevatorId && e.elevatorId !== ids[i]) throw new HttpError(400, "قائمة الفحص لا تطابق مصاعد الزيارة. أغلق النافذة وافتحها من جديد.");
      if (ids[i]) e.elevatorId = ids[i];
    }
  }
  if (
    list.length !== count ||
    list.some(
      (e, i) =>
        e.number !== i + 1 ||
        new Set(e.checks.map((c) => c.id)).size !== e.checks.length,
    )
  )
    throw new HttpError(
      400,
      "قائمة الفحص يجب أن تشمل كل مصعد مرة واحدة وبنوداً غير مكررة",
    );
}
export async function updateVisit(id: string, raw: unknown, userId: string) {
  const input = visitUpdateSchema.parse(raw);
  await withTx(async (c) => {
    const row = (
      await c.query("select * from monthly_visits where id=$1 for update", [id])
    ).rows[0];
    if (!row) throw new HttpError(404, "الزيارة غير موجودة");
    if (row.version !== input.version)
      throw new HttpError(
        409,
        "تم تعديل الزيارة من مستخدم آخر. أغلق النافذة وافتحها من جديد.",
      );
    if (row.status.startsWith("completed"))
      throw new HttpError(409, "الزيارة مكتملة؛ نتائجها محفوظة في السجل");
    const contract = (
      await c.query(
        `select d.meta,d.issue_date,coalesce(t.requires_periodic_visits,true) as periodic from documents d left join contract_tracking t on t.root_id=d.root_id
      where d.root_id=$1 and d.status='confirmed' and coalesce(t.state,'active')='active' order by d.revision desc limit 1`,
        [row.contract_root_id],
      )
    ).rows[0];
    if (!contract) throw new HttpError(409, "العقد غير فعّال");
    if (!contract.periodic) throw new HttpError(409, "هذا العقد معاملة فقط، بلا زيارات دورية");
    await c.query("select set_config('app.visit_user',$1,true)", [userId]);
    if (input.action === "reschedule") {
      const date = skipFriday(input.date),
        start = contract.meta.startDate || contract.issue_date;
      const end = contract.meta.endDate;
      if (date < start || (end && date > skipFriday(end)))
        throw new HttpError(400, "الموعد خارج فترة العقد");
      await c.query(
        `update monthly_visits set scheduled_date=$2,status='scheduled',incomplete_reason='',version=version+1,updated_at=now() where id=$1`,
        [id, date],
      );
    } else {
      validateChecklist(input.checklist, row.elevators_count, row.elevator_ids ?? []);
      if (input.action === "save") {
        await c.query(
          "update monthly_visits set checklist=$2::jsonb,notes=$3,version=version+1,updated_at=now() where id=$1",
          [id, JSON.stringify(input.checklist), input.notes],
        );
        if (input.saveTemplate)
          for (const elevator of input.checklist) {
            // قالب لكل مصعد (يتبعه أينما وقع ترتيبه)، والزيارات القديمة بلا معرّف: بالموضع
            const checks = JSON.stringify(elevator.checks.map(({ id, label }) => ({ id, label })));
            if (elevator.elevatorId)
              await c.query(
                `insert into visit_checklist_templates(contract_root_id,elevator_no,elevator_id,title,checks) values($1,$2,$3,$4,$5::jsonb)
                 on conflict (contract_root_id, elevator_id) where elevator_id is not null
                 do update set elevator_no=excluded.elevator_no,title=excluded.title,checks=excluded.checks`,
                [row.contract_root_id, elevator.number, elevator.elevatorId, elevator.title, checks],
              );
            else
              await c.query(
                `insert into visit_checklist_templates(contract_root_id,elevator_no,title,checks) values($1,$2,$3,$4::jsonb)
                 on conflict (contract_root_id, elevator_no) where elevator_id is null do update set title=excluded.title,checks=excluded.checks`,
                [row.contract_root_id, elevator.number, elevator.title, checks],
              );
          }
      } else {
        if (row.scheduled_date > todayRiyadh())
          throw new HttpError(400, "لا يمكن إنهاء زيارة لم يحن موعدها بعد");
        const checks = input.checklist.flatMap((e) => e.checks);
        if (input.status === "not_completed" && !input.reason)
          throw new HttpError(400, "سبب عدم إتمام الزيارة مطلوب");
        if (
          input.status !== "not_completed" &&
          checks.some((c) => c.state === "pending")
        )
          throw new HttpError(400, "أكمل فحص جميع المصاعد أولاً");
        if (
          input.status === "completed_clear" &&
          checks.some((c) => c.state === "issue")
        )
          throw new HttpError(
            400,
            "توجد ملاحظات في قائمة الفحص؛ اختر مكتملة مع ملاحظات",
          );
        if (
          input.status === "completed_notes" &&
          !input.notes &&
          !checks.some((c) => c.state === "issue" && c.note)
        )
          throw new HttpError(400, "دوّن الملاحظات المطلوب معالجتها");
        await c.query(
          `update monthly_visits set checklist=$2::jsonb,status=$3,notes=$4,incomplete_reason=$5,
          completed_at=case when $3='not_completed' then null else now() end,completed_by=case when $3='not_completed' then null else $6::uuid end,
          version=version+1,updated_at=now() where id=$1`,
          [
            id,
            JSON.stringify(input.checklist),
            input.status,
            input.notes,
            input.status === "not_completed" ? input.reason : "",
            userId,
          ],
        );
      }
    }
  });
  return getVisit(id);
}
export async function pendingVisitQuotes() {
  return (
    await pool.query<Row>(
      `${SELECT} where v.status='completed_notes' and v.quote_root_id is null order by v.completed_at desc`,
    )
  ).rows.map(map);
}
// صفحة العقد تتحدث كل ثانية (AutoRefresh): التوليد يقفل ويمسح كل العقود، فيكفي مرة في الدقيقة من هذا المسار.
// الحفظ والاعتماد والعامل الدوري يولّدون مباشرة، فلا يتأخر ظهور زيارة بسبب هذا الحد.
let lastPageGenerate = 0;
export async function contractVisits(rootId: string) {
  if (Date.now() - lastPageGenerate > 60_000) { lastPageGenerate = Date.now(); await generateVisits(); }
  const visits = (
    await pool.query<Row>(
      `${SELECT} where v.contract_root_id=$1 and ${PERIODIC_VISIT} order by v.scheduled_date desc`,
      [rootId],
    )
  ).rows.map(map);
  const next = (
    await pool.query(
      "select next_visit_date from contract_tracking where root_id=$1",
      [rootId],
    )
  ).rows[0]?.next_visit_date as string | null;
  return { visits, next };
}
