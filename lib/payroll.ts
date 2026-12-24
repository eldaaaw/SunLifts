import type { PoolClient } from "pg";
import { pool, pgErrorCode, withTx } from "./db";
import { notifyUser } from "./user-notifications";
import { HttpError } from "./errors";
import { round2 } from "./totals";
import { latinDigits, parseAmount } from "./vat";
import {
  CREDIT_KINDS, DEFAULT_PAYROLL_SETTINGS, ENTRY_KINDS, ENTRY_LABEL, fmtHours, grossSalary, hourlyRate, isCredit, monthLabel, overtimeAmount, parseHours,
  type Employee, type EmployeeInput, type EmployeeSummary, type EntryInput, type EntryKind, type EntryStatus, type PayrollEntry, type PayrollSettings,
  type PendingOvertime, type SupportOption,
} from "./payroll-types";

// الرواتب: الموظفون وحركاتهم (راتب، إضافي، بدل مناوبة، مكافأة، خصم، صرف) والرصيد المتبقي لكل موظف.
// كل المبالغ تُحسب هنا (الإضافي من الراتب الأساسي المسجّل وقت الإدخال)، ولا يُعتمد على ما يرسله المتصفح.

const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const clean = (s: unknown, max: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max + 1);
const monthEnd = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
const NOT_FOUND = "الموظف غير موجود (ربما حُذف)";
const CREDIT_SQL = `kind in (${CREDIT_KINDS.map((k) => `'${k}'`).join(",")})`;
const MAX_AMOUNT = 10_000_000;
type Q = Pick<PoolClient, "query">;
/** شهر الحركة: للراتب شهره، ولغيره شهر تاريخها */
const MONTH_SQL = `to_char(coalesce(p.period, date_trunc('month', p.entry_date)::date), 'YYYY-MM')`;
const entryMonth = (kind: EntryKind, date: string, period: string | null) => (kind === "salary" && period ? period.slice(0, 7) : date.slice(0, 7));
/** صلاحيات من ينفّذ: الاعتماد يتجاوز إقفال الشهر */
export type Actor = { id: string; canApprove: boolean };

/* ---------------- إقفال الشهر ---------------- */
export async function lockedMonths(): Promise<string[]> {
  return (await pool.query(`select to_char(period, 'YYYY-MM') m from payroll_months order by period`)).rows.map((r) => r.m);
}
/** الشهر المقفل: لا تُضاف حركاته ولا تُعدَّل ولا تُحذف إلا بصلاحية الاعتماد */
async function assertOpen(c: Q, months: string[], actor: Actor) {
  if (actor.canApprove) return;
  const list = [...new Set(months)].filter(isMonth);
  if (!list.length) return;
  const hit = (await c.query(`select to_char(period, 'YYYY-MM') m from payroll_months where period = any($1::date[]) order by period limit 1`, [list.map((m) => `${m}-01`)])).rows[0];
  if (hit) throw new HttpError(409, `شهر ${monthLabel(hit.m)} مقفل، فلا تُضاف حركاته ولا تُعدَّل. يفتحه من لديه صلاحية اعتماد الرواتب.`);
}
export async function setMonthLock(month: string, locked: boolean, by: string): Promise<void> {
  if (!isMonth(month)) throw new HttpError(400, "الشهر غير صحيح");
  if (locked) {
    const pending = Number((await pool.query(
      `select count(*) n from payroll_entries p where p.status = 'pending' and ${MONTH_SQL} = $1`, [month])).rows[0].n);
    if (pending) throw new HttpError(409, `في هذا الشهر إضافي بانتظار الاعتماد (${pending}). اعتمده أو ارفضه قبل الإقفال.`);
    await pool.query(`insert into payroll_months (period, locked_by) values ($1::date, $2) on conflict (tenant_id, period) do nothing`, [`${month}-01`, by]);
  } else {
    await pool.query(`delete from payroll_months where period = $1::date`, [`${month}-01`]);
  }
}

/* ---------------- الإعدادات ---------------- */
export async function getPayrollSettings(): Promise<PayrollSettings> {
  const v = (await pool.query(`select value from app_settings where key = 'payroll'`)).rows[0]?.value ?? {};
  const n = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);
  return { cdShiftAllowance: n(v.cdShiftAllowance, DEFAULT_PAYROLL_SETTINGS.cdShiftAllowance), overtimeRate: n(v.overtimeRate, DEFAULT_PAYROLL_SETTINGS.overtimeRate) };
}
export async function savePayrollSettings(v: Record<string, unknown>): Promise<PayrollSettings> {
  const allowance = parseAmount(v.cdShiftAllowance as string | number);
  if (!Number.isFinite(allowance) || allowance < 0 || allowance > 100_000) throw new HttpError(400, "بدل المناوبة يجب أن يكون مبلغاً صحيحاً");
  const rate = parseAmount(v.overtimeRate as string | number);
  if (!Number.isFinite(rate) || rate < 100 || rate > 500) throw new HttpError(400, "نسبة الإضافي بين 100% و500%");
  const s: PayrollSettings = { cdShiftAllowance: round2(allowance), overtimeRate: round2(rate) };
  await pool.query(`insert into app_settings (key, value, updated_at) values ('payroll', $1::jsonb, now())
                    on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()`, [JSON.stringify(s)]);
  return s;
}

/* ---------------- الموظفون ---------------- */
const EMP_COLS = `e.id, e.user_id, e.name, e.job_title, e.phone, e.base_salary::float8 base_salary, e.housing_allowance::float8 housing_allowance,
  e.transport_allowance::float8 transport_allowance, e.other_allowance::float8 other_allowance, to_char(e.start_date, 'YYYY-MM-DD') start_date, e.active, e.notes`;
type EmpRow = { id: string; user_id: string | null; name: string; job_title: string; phone: string; base_salary: number; housing_allowance: number; transport_allowance: number; other_allowance: number; start_date: string | null; active: boolean; notes: string };
const toEmployee = (r: EmpRow): Employee => ({
  id: r.id, userId: r.user_id, name: r.name, jobTitle: r.job_title, phone: r.phone, baseSalary: r.base_salary, housingAllowance: r.housing_allowance,
  transportAllowance: r.transport_allowance, otherAllowance: r.other_allowance, startDate: r.start_date, active: r.active, notes: r.notes,
});

/** الموظفون مع أرقام الشهر المختار (YYYY-MM) والرصيد الكلي */
export async function listEmployees(month: string): Promise<EmployeeSummary[]> {
  if (!isMonth(month)) throw new HttpError(400, "الشهر غير صحيح");
  const from = `${month}-01`, to = monthEnd(month);
  const { rows } = await pool.query(
    `select ${EMP_COLS},
       coalesce(sum(p.amount) filter (where p.${CREDIT_SQL}), 0)::float8 credited,
       coalesce(sum(p.amount) filter (where not p.${CREDIT_SQL}), 0)::float8 debited,
       (select count(*)::int from payroll_entries x where x.employee_id = e.id and x.status = 'pending') pending,
       coalesce(sum(p.amount) filter (where p.kind = 'salary' and p.period = $1::date), 0)::float8 m_salary,
       coalesce(sum(p.amount) filter (where p.kind = 'overtime' and p.entry_date between $1::date and $2::date), 0)::float8 m_overtime,
       coalesce(sum(p.hours) filter (where p.kind = 'overtime' and p.entry_date between $1::date and $2::date), 0)::float8 m_hours,
       coalesce(sum(p.amount) filter (where p.kind = 'cd_shift' and p.entry_date between $1::date and $2::date), 0)::float8 m_allow,
       coalesce(sum(p.amount) filter (where p.kind = 'bonus' and p.entry_date between $1::date and $2::date), 0)::float8 m_bonus,
       coalesce(sum(p.amount) filter (where p.kind = 'deduction' and p.entry_date between $1::date and $2::date), 0)::float8 m_ded,
       coalesce(sum(p.amount) filter (where p.kind = 'payment' and p.entry_date between $1::date and $2::date), 0)::float8 m_paid,
       bool_or(p.kind = 'salary' and p.period = $1::date) is true accrued
     from payroll_employees e left join payroll_entries p on p.employee_id = e.id and p.status = 'approved'
     group by e.id order by e.active desc, e.name`, [from, to]);
  return rows.map((r) => ({
    ...toEmployee(r),
    month: { salary: r.m_salary, overtime: r.m_overtime, overtimeHours: r.m_hours, allowances: r.m_allow, bonus: r.m_bonus, deductions: r.m_ded, paid: r.m_paid },
    credited: round2(r.credited), debited: round2(r.debited), balance: round2(r.credited - r.debited), salaryAccrued: r.accrued, pending: r.pending,
  }));
}

export async function getEmployee(id: string): Promise<Employee> {
  const r = isUuid(id) ? (await pool.query<EmpRow>(`select ${EMP_COLS} from payroll_employees e where e.id = $1`, [id])).rows[0] : null;
  if (!r) throw new HttpError(404, NOT_FOUND);
  return toEmployee(r);
}

/** حسابات فريق العمل غير المرتبطة بموظف بعد (لإضافتها بأسمائها وأرقامها) */
export async function teamCandidates(): Promise<{ id: string; name: string; phone: string; jobTitle: string }[]> {
  const { rows } = await pool.query(
    `select u.id, coalesce(nullif(u.display_name, ''), u.username) name, coalesce(u.phone, '') phone, coalesce(u.job_title, '') job_title
       from users u where u.active and not exists (select 1 from payroll_employees e where e.user_id = u.id) order by 2`);
  return rows.map((r) => ({ id: r.id, name: r.name, phone: r.phone, jobTitle: r.job_title }));
}

export function checkEmployeeInput(v: Record<string, unknown>): EmployeeInput {
  const name = clean(v.name, 120);
  if (!name) throw new HttpError(400, "اكتب اسم الموظف");
  if (name.length > 120) throw new HttpError(400, "الاسم طويل جداً");
  const jobTitle = clean(v.jobTitle, 80);
  if (jobTitle.length > 80) throw new HttpError(400, "المسمى الوظيفي طويل جداً");
  const phone = latinDigits(clean(v.phone, 30)).replace(/[^\d+\s-]/g, "");
  const money = (x: unknown, label: string) => {
    const n = String(x ?? "").trim() === "" ? 0 : parseAmount(x as string | number);
    if (!Number.isFinite(n) || n < 0 || n > MAX_AMOUNT) throw new HttpError(400, `${label} يجب أن يكون مبلغاً صحيحاً`);
    return round2(n);
  };
  const startDate = v.startDate ? String(v.startDate) : null;
  if (startDate && !isDate(startDate)) throw new HttpError(400, "تاريخ المباشرة غير صحيح");
  const notes = String(v.notes ?? "").trim();
  if (notes.length > 500) throw new HttpError(400, "الملاحظات طويلة جداً");
  return {
    userId: isUuid(v.userId) ? v.userId : null, name, jobTitle, phone,
    baseSalary: money(v.baseSalary, "الراتب الأساسي"), housingAllowance: money(v.housingAllowance, "بدل السكن"),
    transportAllowance: money(v.transportAllowance, "بدل المواصلات"), otherAllowance: money(v.otherAllowance, "البدلات الأخرى"),
    startDate, notes, active: v.active === undefined ? undefined : v.active === true,
  };
}

const linkTaken = (e: unknown) => { if (pgErrorCode(e) === "23505") throw new HttpError(409, "هذا الحساب مرتبط بموظف آخر"); throw e; };

export async function createEmployee(i: EmployeeInput, by: string): Promise<Employee> {
  const { rows } = await pool.query(
    `insert into payroll_employees (user_id, name, job_title, phone, base_salary, housing_allowance, transport_allowance, other_allowance, start_date, notes, created_by)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning id`,
    [i.userId, i.name, i.jobTitle, i.phone, i.baseSalary, i.housingAllowance, i.transportAllowance, i.otherAllowance, i.startDate, i.notes, by]).catch(linkTaken);
  return getEmployee(rows[0].id);
}

export async function updateEmployee(id: string, i: EmployeeInput): Promise<Employee> {
  await getEmployee(id);
  await pool.query(
    `update payroll_employees set user_id=$2, name=$3, job_title=$4, phone=$5, base_salary=$6, housing_allowance=$7, transport_allowance=$8, other_allowance=$9,
            start_date=$10, notes=$11, active=coalesce($12, active), updated_at=now() where id=$1`,
    [id, i.userId, i.name, i.jobTitle, i.phone, i.baseSalary, i.housingAllowance, i.transportAllowance, i.otherAllowance, i.startDate, i.notes, i.active ?? null]).catch(linkTaken);
  return getEmployee(id);
}

/** يحذف الموظف نهائياً إن لم تكن له حركات، وإلا يُطلب إيقافه (يبقى كشف حسابه) */
export async function deleteEmployee(id: string): Promise<string> {
  const e = await getEmployee(id);
  const n = Number((await pool.query(`select count(*) n from payroll_entries where employee_id = $1`, [id])).rows[0].n);
  if (n > 0) throw new HttpError(409, "للموظف حركات مسجلة، فلا يُحذف. أوقفه بدلاً من ذلك ليبقى كشف حسابه.");
  await pool.query(`delete from payroll_employees where id = $1`, [id]);
  return e.name;
}

/* ---------------- الحركات ---------------- */
const ENTRY_COLS = `p.id, p.employee_id, p.kind, to_char(p.entry_date, 'YYYY-MM-DD') entry_date, to_char(p.period, 'YYYY-MM') period, p.amount::float8 amount,
  p.hours::float8 hours, p.rate_percent::float8 rate_percent, p.hourly_rate::float8 hourly_rate, p.manual, p.support_id, p.method, p.note,
  (select coalesce(nullif(u.display_name, ''), u.username) from users u where u.id = p.created_by) created_by_name, p.created_at,
  p.status, (select coalesce(nullif(u.display_name, ''), u.username) from users u where u.id = p.updated_by) updated_by_name, p.updated_at, ${MONTH_SQL} as month, p.created_by`;
type EntryRow = { id: string; employee_id: string; kind: EntryKind; entry_date: string; period: string | null; amount: number; hours: number | null; rate_percent: number | null; hourly_rate: number | null; manual: boolean; support_id: string | null; method: string; note: string; created_by_name: string | null; created_at: Date; status: EntryStatus; updated_by_name: string | null; updated_at: Date | null; month: string; created_by: string | null };
const toEntry = (r: EntryRow, balance: number): PayrollEntry => ({
  id: r.id, employeeId: r.employee_id, kind: r.kind, date: r.entry_date, period: r.period, amount: r.amount, hours: r.hours, ratePercent: r.rate_percent,
  hourlyRate: r.hourly_rate, manual: r.manual, supportId: r.support_id, method: r.method, note: r.note, createdByName: r.created_by_name,
  createdAt: r.created_at.toISOString(), status: r.status, updatedByName: r.updated_by_name, updatedAt: r.updated_at?.toISOString() ?? null, month: r.month,
  balance: round2(balance),
});

/** كشف حساب الموظف: الرصيد الافتتاحي قبل «من»، ثم الحركات المعتمدة بالترتيب الزمني ورصيد بعد كل حركة، والإضافي المنتظر اعتماده منفصلاً */
export async function statement(id: string, from?: string, to?: string): Promise<{
  employee: Employee; opening: number; entries: PayrollEntry[]; pending: PayrollEntry[]; totals: { credited: number; debited: number; closing: number; paid: number; overtimeHours: number };
}> {
  const employee = await getEmployee(id);
  const f = from && isDate(from) ? from : null, t = to && isDate(to) ? to : null;
  const opening = f ? Number((await pool.query(
    `select coalesce(sum(case when ${CREDIT_SQL} then amount else -amount end), 0)::float8 b from payroll_entries where employee_id = $1 and status = 'approved' and entry_date < $2::date`, [id, f])).rows[0].b) : 0;
  const { rows } = await pool.query<EntryRow>(
    `select ${ENTRY_COLS} from payroll_entries p where p.employee_id = $1 and ($2::date is null or p.entry_date >= $2::date) and ($3::date is null or p.entry_date <= $3::date)
      order by p.entry_date, p.created_at`, [id, f, t]);
  let bal = opening, credited = 0, debited = 0, paid = 0, hours = 0;
  const entries = rows.filter((r) => r.status === "approved").map((r): PayrollEntry => {
    if (isCredit(r.kind)) { bal += r.amount; credited += r.amount; } else { bal -= r.amount; debited += r.amount; }
    if (r.kind === "payment") paid += r.amount;
    if (r.kind === "overtime") hours += r.hours ?? 0;
    return toEntry(r, bal);
  });
  const pending = rows.filter((r) => r.status === "pending").map((r) => toEntry(r, 0));
  return { employee, opening: round2(opening), entries, pending, totals: { credited: round2(credited), debited: round2(debited), closing: round2(bal), paid: round2(paid), overtimeHours: round2(hours) } };
}

export function checkEntryInput(v: Record<string, unknown>): EntryInput {
  if (!isUuid(v.employeeId)) throw new HttpError(400, "اختر الموظف");
  const kind = v.kind as EntryKind;
  if (!ENTRY_KINDS.includes(kind)) throw new HttpError(400, "نوع الحركة غير صحيح");
  const date = String(v.date ?? "");
  if (!isDate(date)) throw new HttpError(400, "اختر التاريخ");
  const num = (x: unknown) => (x === null || x === undefined || String(x).trim() === "" ? null : parseAmount(x as string | number));
  const amount = num(v.amount), ratePercent = num(v.ratePercent);
  // الوقت «2:30» (أو ساعات عشرية)، بدقة الدقيقة
  const hours = v.hours === null || v.hours === undefined || String(v.hours).trim() === "" ? null : parseHours(v.hours);
  if (amount !== null && (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT)) throw new HttpError(400, "المبلغ يجب أن يكون أكبر من صفر");
  if (hours !== null && (!Number.isFinite(hours) || hours <= 0 || hours > 400)) throw new HttpError(400, "الوقت غير صحيح. اكتبه بالساعات والدقائق مثل 2:30");
  if (ratePercent !== null && (!Number.isFinite(ratePercent) || ratePercent < 100 || ratePercent > 500)) throw new HttpError(400, "نسبة الإضافي بين 100% و500%");
  const period = v.period ? String(v.period).slice(0, 7) : null;
  if (period && !isMonth(period)) throw new HttpError(400, "شهر الراتب غير صحيح");
  const method = clean(v.method, 40), note = clean(v.note, 300);
  if (method.length > 40) throw new HttpError(400, "طريقة الصرف طويلة جداً");
  if (note.length > 300) throw new HttpError(400, "البيان طويل جداً (الحد 300 حرف)");
  return { employeeId: v.employeeId, kind, date, amount: amount === null ? null : round2(amount), hours: hours === null ? null : Math.round(hours * 10_000) / 10_000,
    ratePercent, manual: v.manual === true, supportId: isUuid(v.supportId) ? v.supportId : null, method, note, period };
}

/**
 * يسجّل حركة. الإضافي يُحسب من الراتب الأساسي (أو مبلغ يدوي)، وبدل المناوبة من الإعدادات إن لم يُحدَّد.
 * status = pending لإضافي المشرف (لا يدخل الرصيد حتى يُعتمد). الشهر المقفل يُرفض لمن لا يملك الاعتماد.
 */
export async function addEntry(i: EntryInput, actor: Actor, status: EntryStatus = "approved"): Promise<PayrollEntry> {
  const by = actor.id;
  const e = await getEmployee(i.employeeId);
  await assertOpen(pool, [entryMonth(i.kind, i.date, i.period)], actor);
  const s = await getPayrollSettings();
  let amount = i.amount, hours: number | null = null, rate: number | null = null, hourly: number | null = null, manual = false;
  let period: string | null = null, supportId: string | null = null;
  switch (i.kind) {
    case "salary": {
      const ym = i.period ?? i.date.slice(0, 7);
      period = `${ym}-01`;
      amount = amount ?? grossSalary(e);
      if (!amount) throw new HttpError(400, "لا يوجد راتب مسجّل لهذا الموظف. اكتب المبلغ أو حدّث بياناته.");
      break;
    }
    case "overtime": {
      if (!i.hours) throw new HttpError(400, "اكتب عدد ساعات الإضافي");
      hours = i.hours;
      rate = i.ratePercent ?? s.overtimeRate;
      hourly = Math.round(hourlyRate(e.baseSalary) * 10_000) / 10_000;
      if (i.manual) {
        if (!amount) throw new HttpError(400, "اكتب مبلغ الإضافي اليدوي");
        manual = true;
      } else {
        if (!e.baseSalary) throw new HttpError(400, "الراتب الأساسي للموظف غير مسجّل، فلا يُحسب الإضافي. سجّله أو أدخل مبلغاً يدوياً.");
        amount = overtimeAmount(e.baseSalary, hours, rate);
      }
      break;
    }
    case "cd_shift": {
      amount = amount ?? s.cdShiftAllowance;
      if (!amount) throw new HttpError(400, "حدّد مبلغ بدل المناوبة في إعدادات الرواتب");
      supportId = i.supportId;
      if (supportId && !(await pool.query(`select 1 from civil_defense_supports where id = $1`, [supportId])).rowCount) throw new HttpError(400, "المساندة غير موجودة");
      break;
    }
    default:
      if (!amount) throw new HttpError(400, "اكتب المبلغ");
  }
  try {
    const { rows } = await pool.query(
      `insert into payroll_entries (employee_id, kind, entry_date, period, amount, hours, rate_percent, hourly_rate, manual, support_id, method, note, created_by, status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
      [e.id, i.kind, i.date, period, amount, hours, rate, hourly, manual, supportId, i.kind === "payment" ? i.method : "", i.note, by, status]);
    const st = await statement(e.id);
    return [...st.entries, ...st.pending].find((x) => x.id === rows[0].id)!;
  } catch (x) {
    if (pgErrorCode(x) === "23505") {
      if (i.kind === "salary") throw new HttpError(409, `راتب شهر ${period!.slice(0, 7)} مسجّل مسبقاً لهذا الموظف`);
      throw new HttpError(409, "بدل هذه المساندة احتُسب مسبقاً");
    }
    throw x;
  }
}

async function loadEntry(c: Q, id: string, lock = false): Promise<EntryRow> {
  const r = isUuid(id) ? (await c.query<EntryRow>(`select ${ENTRY_COLS} from payroll_entries p where p.id = $1${lock ? " for update" : ""}`, [id])).rows[0] : undefined;
  if (!r) throw new HttpError(404, "الحركة غير موجودة (ربما حُذفت)");
  return r;
}
/** وصف الحركة لسجل العمليات: «عمل إضافي 2026-11-05 · 2:30 ساعة · 156.25» */
const entryLabel = (x: { kind: EntryKind; entry_date?: string; date?: string; hours: number | null; amount: number; note: string; period?: string | null }) =>
  [ENTRY_LABEL[x.kind], x.kind === "salary" && x.period ? x.period.slice(0, 7) : x.entry_date ?? x.date, x.hours ? `${fmtHours(x.hours)} ساعة` : "", String(x.amount), x.note]
    .filter(Boolean).join(" · ");

export async function deleteEntry(id: string, actor: Actor): Promise<{ employeeId: string; label: string }> {
  return withTx(async (c) => {
    const cur = await loadEntry(c, id, true);
    await assertOpen(c, [cur.month], actor);
    await c.query(`delete from payroll_entries where id = $1`, [id]);
    return { employeeId: cur.employee_id, label: entryLabel(cur) };
  });
}

/**
 * تعديل حركة مسجلة (خطأ في التاريخ أو المبلغ أو الساعات) بدل حذفها وإعادتها. النوع والموظف لا يتغيران.
 * الإضافي المحسوب يُعاد حسابه بأجر الساعة المحفوظ وقت تسجيله (زيادة الراتب لاحقاً لا تغيّر إضافياً قديماً).
 * يعيد وصف الحركة قبل التعديل وبعده لسجل العمليات.
 */
export async function updateEntry(id: string, v: Record<string, unknown>, actor: Actor): Promise<{ employeeId: string; before: string; after: string }> {
  return withTx(async (c) => {
    const cur = await loadEntry(c, id, true);
    const i = checkEntryInput({ ...v, employeeId: cur.employee_id, kind: cur.kind });
    let amount = cur.amount, hours = cur.hours, rate = cur.rate_percent, hourly = cur.hourly_rate, manual = cur.manual;
    let period: string | null = cur.period ? `${cur.period}-01` : null;
    switch (cur.kind) {
      case "salary":
        period = `${i.period ?? cur.period ?? i.date.slice(0, 7)}-01`;
        amount = i.amount ?? cur.amount;
        break;
      case "overtime": {
        if (!i.hours) throw new HttpError(400, "اكتب وقت الإضافي (مثل 2:30)");
        hours = i.hours; rate = i.ratePercent ?? cur.rate_percent ?? (await getPayrollSettings()).overtimeRate; manual = i.manual;
        if (manual) {
          if (!i.amount) throw new HttpError(400, "اكتب مبلغ الإضافي اليدوي");
          amount = i.amount;
        } else if (!cur.manual && hours === cur.hours && rate === cur.rate_percent) {
          amount = cur.amount;   // لم يتغير الحساب
        } else {
          if (!hourly) {
            const e = await getEmployee(cur.employee_id);
            if (!e.baseSalary) throw new HttpError(400, "الراتب الأساسي للموظف غير مسجّل، فلا يُحسب الإضافي. أدخل مبلغاً يدوياً.");
            hourly = Math.round(hourlyRate(e.baseSalary) * 10_000) / 10_000;
          }
          amount = round2(hourly * hours * (rate / 100));
        }
        break;
      }
      default:
        amount = i.amount ?? cur.amount;
    }
    if (!(amount > 0)) throw new HttpError(400, "المبلغ يجب أن يكون أكبر من صفر");
    await assertOpen(c, [cur.month, entryMonth(cur.kind, i.date, period)], actor);
    try {
      await c.query(
        `update payroll_entries set entry_date = $2, period = $3, amount = $4, hours = $5, rate_percent = $6, hourly_rate = $7, manual = $8,
                method = $9, note = $10, updated_by = $11, updated_at = now() where id = $1`,
        [id, i.date, period, amount, hours, rate, hourly, manual, cur.kind === "payment" ? i.method : cur.method, i.note, actor.id]);
    } catch (x) {
      if (pgErrorCode(x) === "23505") throw new HttpError(409, `راتب شهر ${period!.slice(0, 7)} مسجّل مسبقاً لهذا الموظف`);
      throw x;
    }
    return {
      employeeId: cur.employee_id, before: entryLabel(cur),
      after: entryLabel({ kind: cur.kind, date: i.date, period, hours, amount, note: i.note }),
    };
  });
}

/* ---------------- اعتماد إضافي المشرفين ---------------- */
export async function listPendingOvertime(): Promise<PendingOvertime[]> {
  const { rows } = await pool.query<EntryRow & { employee_name: string }>(
    `select ${ENTRY_COLS}, e.name employee_name from payroll_entries p join payroll_employees e on e.id = p.employee_id
      where p.status = 'pending' order by p.entry_date, p.created_at`);
  return rows.map((r) => ({ ...toEntry(r, 0), employeeName: r.employee_name }));
}
/** اعتماد (يدخل الرصيد) أو رفض (يُحذف) إضافي سجّله مشرف، ويُبلَّغ المشرف بالنتيجة */
export async function decidePending(id: string, approve: boolean, actor: Actor): Promise<{ employeeId: string; label: string }> {
  const r = await withTx(async (c) => {
    const cur = await loadEntry(c, id, true);
    if (cur.status !== "pending") throw new HttpError(409, "هذه الحركة معتمدة مسبقاً");
    if (approve) await c.query(`update payroll_entries set status = 'approved', approved_by = $2, approved_at = now() where id = $1`, [id, actor.id]);
    else await c.query(`delete from payroll_entries where id = $1`, [id]);
    const name = (await c.query(`select name from payroll_employees where id = $1`, [cur.employee_id])).rows[0]?.name as string ?? "";
    return { cur, name };
  });
  const sup = r.cur.created_by;
  if (sup && sup !== actor.id) {
    await notifyUser({ userId: sup, kind: "payroll.overtime", refId: id, actorId: actor.id, href: "/my/overtime",
      title: `${approve ? "اعتُمد" : "رُفض"} إضافي ${r.name} · ${fmtHours(r.cur.hours)} ساعة · ${r.cur.entry_date}` }).catch(() => {});
  }
  return { employeeId: r.cur.employee_id, label: entryLabel(r.cur) };
}

/** يثبت راتب الشهر (الإجمالي: الأساسي والبدلات) لكل الموظفين الفعّالين الذين لم يُثبت راتبهم بعد */
export async function accrueSalaries(month: string, by: string): Promise<{ created: number; skipped: number }> {
  if (!isMonth(month)) throw new HttpError(400, "الشهر غير صحيح");
  return withTx(async (c) => {
    const { rows } = await c.query(
      `insert into payroll_entries (employee_id, kind, entry_date, period, amount, note, created_by)
       select e.id, 'salary', $2::date, $1::date, e.base_salary + e.housing_allowance + e.transport_allowance + e.other_allowance, '', $3
         from payroll_employees e
        where e.active and e.base_salary + e.housing_allowance + e.transport_allowance + e.other_allowance > 0
          and not exists (select 1 from payroll_entries p where p.employee_id = e.id and p.kind = 'salary' and p.period = $1::date)
       returning id`, [`${month}-01`, monthEnd(month), by]);
    const active = Number((await c.query(`select count(*) n from payroll_employees where active`)).rows[0].n);
    return { created: rows.length, skipped: active - rows.length };
  });
}

/** مساندات الدفاع المدني (آخر 120 يوماً والقادمة) التي لم يُحتسب بدلها لأي موظف */
export async function availableSupports(): Promise<SupportOption[]> {
  const { rows } = await pool.query(
    `select s.id, to_char(s.shift_date, 'YYYY-MM-DD') date, s.agent, s.center, s.status from civil_defense_supports s
      where s.shift_date >= (now() at time zone 'Asia/Riyadh')::date - 120 and s.status <> 'missed'
        and not exists (select 1 from payroll_entries p where p.support_id = s.id)
      order by s.shift_date desc limit 100`);
  return rows;
}

/* ---------------- راتبي ---------------- */
/** سجل رواتب المستخدم نفسه (المربوط بحسابه)، أو null */
export async function employeeIdForUser(userId: string): Promise<string | null> {
  return (await pool.query(`select id from payroll_employees where user_id = $1`, [userId])).rows[0]?.id ?? null;
}

/* ---------------- إضافي المشرف لفريقه (بالساعات، بلا مبالغ) ---------------- */
export type TeamMember = { id: string; name: string; jobTitle: string };
/** موظفو الرواتب الفعّالون في الفرق التي يشرف عليها المستخدم (عدا نفسه) */
export async function supervisedEmployees(userId: string): Promise<TeamMember[]> {
  const { rows } = await pool.query(
    `select distinct e.id, e.name, e.job_title from payroll_employees e
       join work_team_members m on m.user_id = e.user_id join work_teams t on t.id = m.team_id
      where t.supervisor_id = $1 and e.active and e.user_id <> $1 order by e.name`, [userId]);
  return rows.map((r) => ({ id: r.id, name: r.name, jobTitle: r.job_title }));
}
/** ما سجّله المشرف: الوقت والحالة فقط (لا مبالغ) */
export type TeamOvertime = { id: string; employeeId: string; employeeName: string; date: string; hours: number; note: string; status: EntryStatus; month: string; locked: boolean };
export async function supervisorOvertime(userId: string): Promise<TeamOvertime[]> {
  const { rows } = await pool.query(
    `select p.id, p.employee_id, e.name, to_char(p.entry_date, 'YYYY-MM-DD') d, p.hours::float8 hours, p.note, p.status, ${MONTH_SQL} as month,
            exists (select 1 from payroll_months m where m.period = date_trunc('month', p.entry_date)::date) as locked
       from payroll_entries p join payroll_employees e on e.id = p.employee_id
      where p.created_by = $1 and p.kind = 'overtime' and p.entry_date >= (now() at time zone 'Asia/Riyadh')::date - 120
      order by p.entry_date desc, p.created_at desc limit 200`, [userId]);
  return rows.map((r) => ({ id: r.id, employeeId: r.employee_id, employeeName: r.name, date: r.d, hours: r.hours, note: r.note, status: r.status, month: r.month, locked: r.locked }));
}
function checkTeamInput(v: Record<string, unknown>) {
  if (!isUuid(v.employeeId)) throw new HttpError(400, "اختر الموظف");
  const date = String(v.date ?? "");
  if (!isDate(date)) throw new HttpError(400, "اختر التاريخ");
  const hours = parseHours(v.hours);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 24) throw new HttpError(400, "الوقت غير صحيح. اكتبه بالساعات والدقائق مثل 2:30");
  const note = clean(v.note, 300);
  if (note.length > 300) throw new HttpError(400, "الملاحظة طويلة جداً");
  return { employeeId: v.employeeId, date, hours: Math.round(hours * 10_000) / 10_000, note };
}
async function assertSupervises(userId: string, employeeId: string) {
  if (!(await supervisedEmployees(userId)).some((m) => m.id === employeeId)) throw new HttpError(403, "هذا الموظف ليس ضمن فريقك");
}
/** يبلّغ من يعتمد الرواتب بإضافي جديد ينتظره */
async function notifyApprovers(title: string, refId: string, actorId: string) {
  const { rows } = await pool.query(
    `select u.id from users u join roles r on r.id = u.role_id where u.active and u.id <> $1 and (r.is_admin or 'payroll.approve' = any(r.permissions))`, [actorId]);
  await Promise.all(rows.map((u) => notifyUser({ userId: u.id, kind: "payroll.pending", refId, actorId, title, href: "/finance/payroll" }).catch(() => {})));
}
/**
 * المشرف يسجّل إضافياً لموظف في فريقه: يُحسب المبلغ بالنسبة الافتراضية ولا يُعرض له.
 * ينتظر اعتماد المحاسب (إلا إن كان المشرف نفسه يملك الاعتماد).
 */
export async function addTeamOvertime(v: Record<string, unknown>, actor: Actor & { name: string }): Promise<{ id: string; employeeName: string; hours: number; status: EntryStatus }> {
  const i = checkTeamInput(v);
  await assertSupervises(actor.id, i.employeeId);
  const status: EntryStatus = actor.canApprove ? "approved" : "pending";
  const e = await addEntry({ employeeId: i.employeeId, kind: "overtime", date: i.date, hours: i.hours, amount: null, ratePercent: null, manual: false,
    supportId: null, method: "", note: i.note, period: null }, actor, status);
  const name = (await getEmployee(i.employeeId)).name;
  if (status === "pending") await notifyApprovers(`إضافي بانتظار الاعتماد: ${name} · ${fmtHours(i.hours)} ساعة · ${i.date} (${actor.name})`, e.id, actor.id);
  return { id: e.id, employeeName: name, hours: i.hours, status };
}
async function ownPending(c: Q, id: string, userId: string): Promise<EntryRow> {
  const cur = await loadEntry(c, id, true);
  if (cur.created_by !== userId || cur.kind !== "overtime") throw new HttpError(403, "لا يمكنك تعديل حركة لم تسجّلها");
  if (cur.status !== "pending") throw new HttpError(409, "اعتُمد هذا الإضافي، فتعديله الآن للمحاسب");
  return cur;
}
export async function updateTeamOvertime(id: string, v: Record<string, unknown>, actor: Actor): Promise<{ employeeId: string; before: string; after: string }> {
  const i = checkTeamInput(v);
  await assertSupervises(actor.id, i.employeeId);
  const [e, s] = await Promise.all([getEmployee(i.employeeId), getPayrollSettings()]);
  if (!e.baseSalary) throw new HttpError(400, "لا يُحسب الإضافي لهذا الموظف بعد. راجع المحاسب.");
  return withTx(async (c) => {
    const cur = await ownPending(c, id, actor.id);
    await assertOpen(c, [cur.month, i.date.slice(0, 7)], actor);
    const hourly = Math.round(hourlyRate(e.baseSalary) * 10_000) / 10_000, rate = s.overtimeRate;
    const amount = overtimeAmount(e.baseSalary, i.hours, rate);
    await c.query(`update payroll_entries set employee_id = $2, entry_date = $3, hours = $4, rate_percent = $5, hourly_rate = $6, manual = false, amount = $7,
                     note = $8, updated_by = $9, updated_at = now() where id = $1`, [id, e.id, i.date, i.hours, rate, hourly, amount, i.note, actor.id]);
    return { employeeId: e.id, before: entryLabel(cur), after: entryLabel({ kind: "overtime", date: i.date, hours: i.hours, amount, note: i.note }) };
  });
}
export async function deleteTeamOvertime(id: string, actor: Actor): Promise<{ employeeId: string; label: string }> {
  return withTx(async (c) => {
    const cur = await ownPending(c, id, actor.id);
    await assertOpen(c, [cur.month], actor);
    await c.query(`delete from payroll_entries where id = $1`, [id]);
    return { employeeId: cur.employee_id, label: entryLabel(cur) };
  });
}
