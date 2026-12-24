-- ترحيل 055: راتبي، وإضافي المشرف لفريقه، وتعديل الحركات، وإقفال الشهر. آمن لو أُعيد تشغيله.
--  - الساعات بدقة الدقيقة (2:20 = 2.3333) بدل منزلتين.
--  - حالة الحركة: approved (تدخل الرصيد) أو pending (إضافي سجّله مشرف، ينتظر اعتماد المحاسب ولا يدخل الرصيد).
--  - payroll_months: الشهر المقفل لا تُضاف إليه حركات ولا تُعدَّل أو تُحذف إلا بصلاحية الاعتماد.
--  - مرة واحدة (العلامة payroll_self_v1): «عرض راتبي» لكل الأدوار، و«تعديل/حذف المطالبات والتحصيلات» لمن يدير السداد.
do $$ begin
  if (select numeric_scale from information_schema.columns where table_name = 'payroll_entries' and column_name = 'hours') is distinct from 4 then
    alter table payroll_entries alter column hours type numeric(8,4);
  end if;
end $$;
alter table payroll_entries add column if not exists status text not null default 'approved';
alter table payroll_entries add column if not exists approved_by uuid references users(id) on delete set null;
alter table payroll_entries add column if not exists approved_at timestamptz;
alter table payroll_entries add column if not exists updated_by uuid references users(id) on delete set null;
alter table payroll_entries add column if not exists updated_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'payroll_entries_status_chk') then
    alter table payroll_entries add constraint payroll_entries_status_chk check (status in ('approved', 'pending'));
  end if;
end $$;
create index if not exists payroll_entries_pending_idx on payroll_entries (created_at) where status = 'pending';

create table if not exists payroll_months (
  period     date primary key check (extract(day from period) = 1),
  locked_at  timestamptz not null default now(),
  locked_by  uuid references users(id) on delete set null
);
alter table payroll_months enable row level security;

do $$ begin
  if exists (select 1 from app_settings where key = 'payroll_self_v1') then return; end if;
  update roles set permissions = array(select distinct p from unnest(permissions || array['payroll.self']) p order by p) where not is_admin;
  update roles set permissions = array(select distinct p from unnest(permissions || array['payments.edit', 'payments.delete']) p order by p)
   where 'payments.manage' = any(permissions);
  insert into app_settings (key, value) values ('payroll_self_v1', to_jsonb(now()::text));
end $$;
