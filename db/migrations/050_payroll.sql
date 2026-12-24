-- ترحيل 050: الرواتب. آمن لو أُعيد تشغيله.
--  - الموظف (سجل رواتب مستقل، ويُربط اختيارياً بحسابه في النظام): الراتب الأساسي والبدلات الثابتة.
--  - حركات الموظف: راتب شهري مستحق، عمل إضافي، بدل مناوبة الدفاع المدني، مكافأة، خصم، صرف.
--    الرصيد المتبقي = المستحقات (راتب + إضافي + بدل مناوبة + مكافأة) − الخصومات − المصروف.
--  - الإضافي حسب نظام العمل: أجر الساعة = الأساسي ÷ 30 ÷ 8، × عدد الساعات × 150% (النسبة قابلة للتعديل، أو مبلغ يدوي).
--  - إعدادات الرواتب في app_settings (المفتاح payroll): بدل المناوبة 250 ريالاً ونسبة الإضافي 150%.
--  - صلاحيات الرواتب (payroll.*) تُمنح لدور «محاسب» مرة واحدة فقط (عند إنشاء الجداول أول مرة).
do $$ begin
  if to_regclass('public.payroll_employees') is null then
    update roles set permissions = array(select distinct unnest(permissions || array['payroll.view','payroll.create','payroll.edit','payroll.delete','payroll.export','payroll.approve']))
     where name = 'محاسب';
  end if;
end $$;

create table if not exists payroll_employees (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid unique references users(id) on delete set null,
  name                text not null check (length(btrim(name)) between 1 and 120),
  job_title           text not null default '' check (length(job_title) <= 80),
  phone               text not null default '' check (length(phone) <= 30),
  base_salary         numeric(12,2) not null default 0 check (base_salary >= 0),
  housing_allowance   numeric(12,2) not null default 0 check (housing_allowance >= 0),
  transport_allowance numeric(12,2) not null default 0 check (transport_allowance >= 0),
  other_allowance     numeric(12,2) not null default 0 check (other_allowance >= 0),
  start_date          date,
  active              boolean not null default true,
  notes               text not null default '' check (length(notes) <= 500),
  created_by          uuid references users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table if not exists payroll_entries (
  id            uuid primary key default gen_random_uuid(),
  employee_id   uuid not null references payroll_employees(id) on delete cascade,
  kind          text not null check (kind in ('salary', 'overtime', 'cd_shift', 'bonus', 'deduction', 'payment')),
  entry_date    date not null,
  period        date check (period is null or extract(day from period) = 1),     -- شهر الراتب (للراتب الشهري)
  amount        numeric(12,2) not null check (amount > 0),
  hours         numeric(6,2) check (hours is null or hours > 0),                 -- الإضافي
  rate_percent  numeric(6,2) check (rate_percent is null or rate_percent > 0),    -- نسبة الإضافي (150)
  hourly_rate   numeric(12,4),                                                   -- أجر الساعة وقت الحساب
  manual        boolean not null default false,                                  -- مبلغ يدوي بدل الحساب
  support_id    uuid unique references civil_defense_supports(id) on delete set null,
  method        text not null default '' check (length(method) <= 40),           -- طريقة الصرف
  note          text not null default '' check (length(note) <= 300),
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists payroll_entries_emp_idx on payroll_entries (employee_id, entry_date, created_at);
-- راتب واحد لكل موظف في الشهر
create unique index if not exists payroll_entries_salary_once on payroll_entries (employee_id, period) where kind = 'salary';

insert into app_settings (key, value) values ('payroll', '{"cdShiftAllowance": 250, "overtimeRate": 150}'::jsonb)
on conflict (key) do nothing;

alter table payroll_employees enable row level security;
alter table payroll_entries   enable row level security;
