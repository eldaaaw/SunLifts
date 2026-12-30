-- =====================================================================
-- 010: تجديد العقود وأعمار الذمم. آمن لو أُعيد.
--  - contract_renewal_events: سجل متابعة التجديد (مسودة، نقل جداول الصيانة، ملاحظة، لن يُجدَّد). end_date يربط القرار بمدة
--    العقد نفسها: تمديد العقد بمراجعة يُعيده إلى قائمة التجديد.
--  - contract_reminder_logs: تذكير واحد لكل (عقد، نهاية، مرحلة 90/60/30/overdue) مهما تكررت المهمة أو تزامنت.
--  - receivable_followups: ملاحظات متابعة التحصيل على العقد أو عرض السعر.
--  - receivable_aging: أعمار المتبقي بصلاحية المستدعي (security_invoker) فتسري عليه RLS.
-- =====================================================================
-- نهاية العقد من بياناته: endDate، وإلا سنة من بدايته (أو من تاريخ إصداره). تاريخ غير صالح لا يُفشل الاستعلام كله
create or replace function contract_end_on(p_meta jsonb, p_issue date) returns date language plpgsql stable as $$
declare s date := p_issue;
begin
  begin
    if nullif(p_meta->>'endDate', '') is not null then return (p_meta->>'endDate')::date; end if;
  exception when invalid_datetime_format or datetime_field_overflow then null;
  end;
  begin
    s := coalesce(nullif(p_meta->>'startDate', '')::date, p_issue);
  exception when invalid_datetime_format or datetime_field_overflow then null;
  end;
  return (s + interval '1 year' - interval '1 day')::date;
end $$;

create table if not exists contract_renewal_events (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null default insert_tenant_id(),
  contract_root_id uuid not null,
  end_date         date not null,
  kind             text not null check (kind in ('draft_created', 'pm_rebound', 'note', 'declined', 'reopened')),
  renewal_root_id  uuid,
  note             text not null default '' check (length(note) <= 1000),
  created_by       uuid,
  created_at       timestamptz not null default now(),
  constraint contract_renewal_events_note check (kind not in ('note', 'declined') or btrim(note) <> ''),
  constraint contract_renewal_events_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint contract_renewal_events_contract_fk foreign key (tenant_id, contract_root_id) references documents (tenant_id, id) on delete cascade,
  constraint contract_renewal_events_renewal_fk foreign key (tenant_id, renewal_root_id) references documents (tenant_id, id) on delete set null (renewal_root_id),
  constraint contract_renewal_events_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists contract_renewal_events_tenant_idx on contract_renewal_events (tenant_id);
create index if not exists contract_renewal_events_contract_idx on contract_renewal_events (contract_root_id, created_at desc);
create index if not exists contract_renewal_events_renewal_idx on contract_renewal_events (renewal_root_id) where renewal_root_id is not null;

create table if not exists contract_reminder_logs (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null default insert_tenant_id(),
  contract_root_id uuid not null,
  end_date         date not null,
  stage            text not null check (stage in ('90', '60', '30', 'overdue')),
  notified_at      timestamptz not null default now(),
  sms_status       text not null default 'none' check (sms_status in ('none', 'pending', 'sending', 'sent', 'failed')),
  sms_attempts     integer not null default 0,
  sms_at           timestamptz,
  constraint contract_reminder_logs_once unique (tenant_id, contract_root_id, end_date, stage),
  constraint contract_reminder_logs_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint contract_reminder_logs_contract_fk foreign key (tenant_id, contract_root_id) references documents (tenant_id, id) on delete cascade
);
create index if not exists contract_reminder_logs_tenant_idx on contract_reminder_logs (tenant_id);
create index if not exists contract_reminder_logs_contract_idx on contract_reminder_logs (contract_root_id);
create index if not exists contract_reminder_logs_sms_idx on contract_reminder_logs (tenant_id) where sms_status in ('pending', 'failed');

create table if not exists receivable_followups (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null default insert_tenant_id(),
  root_id    uuid not null,
  note       text not null check (length(btrim(note)) between 1 and 1000),
  next_on    date,
  created_by uuid,
  created_at timestamptz not null default now(),
  constraint receivable_followups_tenant_fk foreign key (tenant_id) references tenants (id),
  constraint receivable_followups_document_fk foreign key (tenant_id, root_id) references documents (tenant_id, id) on delete cascade,
  constraint receivable_followups_creator_fk foreign key (tenant_id, created_by) references users (tenant_id, id) on delete set null (created_by)
);
create index if not exists receivable_followups_tenant_idx on receivable_followups (tenant_id);
create index if not exists receivable_followups_root_idx on receivable_followups (root_id, created_at desc);

do $$
declare t text;
begin
  foreach t in array array['contract_renewal_events', 'contract_reminder_logs', 'receivable_followups'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('drop policy if exists tenant_isolation on %I', t);
    execute format('create policy tenant_isolation on %I using (tenant_id = current_tenant_id()) with check (tenant_id = current_tenant_id())', t);
    execute format('grant select, insert, update, delete on %I to elevator_app', t);
  end loop;
end $$;

-- أعمار الذمم: سطر لكل مطالبة مفتوحة وسطر لما لم يُطالَب به بعد، فوق contract_balances وquote_balances نفسيهما.
-- مجموع أسطر كل وثيقة = المتبقي عليها بالضبط: ما سُدِّد خارج المطالبات (الرصيد الافتتاحي) يُخصم من أقدمها أولاً.
-- العمر من تاريخ استحقاق المطالبة (أو إصدارها إن لم يُحدد). غير المطالَب به لم يستحق بعد: ضمن «الحالي» وبلا تاريخ.
create or replace view receivable_aging with (security_invoker = true) as
with bal as (
  select 'contract'::text as kind, root_id, doc_id, client_id, serial_number, vat_rate, outstanding
    from contract_balances where state <> 'cancelled' and outstanding > 0
  union all
  select 'quote', root_id, doc_id, client_id, serial_number, vat_rate, outstanding
    from quote_balances where quote_status in ('approved', 'executed') and outstanding > 0
), claims as (
  select coalesce(i.quote_root_id, i.contract_root_id) as root_id, i.id as invoice_id, i.number as invoice_number,
         (i.issued_at at time zone 'Asia/Riyadh')::date as issued_on,
         coalesce(i.due_date, (i.issued_at at time zone 'Asia/Riyadh')::date) as due_on,
         i.amount - coalesce((select sum(p.amount) from payments p where p.invoice_id = i.id), 0) as remaining
    from invoices i
), run as (
  select b.*, c.invoice_id, c.invoice_number, c.issued_on, c.due_on, c.remaining,
         sum(c.remaining) over (partition by b.root_id order by c.due_on, c.invoice_number, c.invoice_id) as cum,
         greatest(sum(c.remaining) over (partition by b.root_id) - b.outstanding, 0) as excess
    from bal b join claims c on c.root_id = b.root_id and c.remaining > 0
), lines as (
  select kind, root_id, doc_id, client_id, serial_number, vat_rate, invoice_id, invoice_number, issued_on, due_on,
         greatest(cum - excess, 0) - greatest(cum - remaining - excess, 0) as amount
    from run
  union all
  select b.kind, b.root_id, b.doc_id, b.client_id, b.serial_number, b.vat_rate, null, null, null, null,
         greatest(b.outstanding - coalesce((select sum(c.remaining) from claims c where c.root_id = b.root_id and c.remaining > 0), 0), 0)
    from bal b
)
select l.kind, l.root_id, l.doc_id, l.client_id, l.serial_number, l.vat_rate, l.invoice_id, l.invoice_number, l.issued_on, l.due_on, l.amount,
       coalesce(greatest(t.today - l.due_on, 0), 0) as days_overdue,
       case when l.due_on is null or l.due_on >= t.today then 'current'
            when t.today - l.due_on <= 30 then '1-30'
            when t.today - l.due_on <= 60 then '31-60'
            when t.today - l.due_on <= 90 then '61-90'
            else '90+' end as bucket
  from lines l cross join (select (now() at time zone 'Asia/Riyadh')::date as today) t
 where l.amount > 0;
grant select on receivable_aging to elevator_app;
grant execute on function contract_end_on(jsonb, date) to elevator_app;
