-- ترحيل 058: السجل المالي مصدراً وحيداً لـ«كم سُدِّد». آمن لو أُعيد تشغيله.
--  - حالة السداد (تم / جزئي / لم يتم) تُحسب من المقبوضات + «المسدَّد خارج النظام» (opening_paid)، ولا تُكتب يدوياً بعد الآن.
--    الأعمدة اليدوية القديمة (payment_status، installments_paid) حُذفت في ترحيل 065.
--  - المستحق (billable) شامل الضريبة: العقد = قيمته × (1 + vat_rate/100)، وعرض السعر = إجماليه (شامل الضريبة أصلاً).
--  - المطالبة (invoices): amount = الإجمالي الذي يدفعه العميل، ويُقسَّم في القاعدة نفسها إلى صافٍ وضريبة (Trigger)
--    بالهللة: net = round(amount × 100 / (100 + vat_rate), 2)، والضريبة = amount − net، فيبقى net + vat = amount دائماً.
--  - مرة واحدة (العلامة 058_payment_ledger): تصنيف المطالبات القديمة (شاملة الضريبة أو بلا ضريبة).
create table if not exists data_migrations (name text primary key, applied_at timestamptz not null default now());

-- 1) ضريبة المطالبات
alter table invoices add column if not exists net_amount numeric(14,2);
alter table invoices add column if not exists vat_rate   numeric(5,2);
alter table invoices add column if not exists vat_amount numeric(14,2);

-- نسبة الضريبة الافتراضية للمطالبة: نسبة وثيقتها (عرض السعر إن كانت عنه، وإلا العقد)، ثم إعداد المنشأة، ثم 15
create or replace function invoice_default_vat_rate(p_quote uuid, p_contract uuid) returns numeric language sql stable as $$
  select coalesce(
    (select d.vat_rate from documents d where d.root_id = coalesce(p_quote, p_contract)
      order by (d.status = 'confirmed') desc, d.revision desc limit 1),
    (select s.vat_rate from company_settings s where s.id = 1),
    15)
$$;
create or replace function invoices_vat_split() returns trigger language plpgsql as $$
begin
  if new.vat_rate is null then new.vat_rate := invoice_default_vat_rate(new.quote_root_id, new.contract_root_id); end if;
  new.net_amount := round(new.amount * 100 / (100 + new.vat_rate), 2);
  new.vat_amount := new.amount - new.net_amount;
  return new;
end $$;
drop trigger if exists trg_invoices_vat_split on invoices;
create trigger trg_invoices_vat_split before insert or update of amount, vat_rate on invoices
  for each row execute function invoices_vat_split();

-- 2) المسدَّد خارج النظام (رصيد افتتاحي أو استثناء موثَّق بسبب)
alter table contract_tracking add column if not exists opening_paid   numeric(14,2) not null default 0;
alter table contract_tracking add column if not exists opening_note   text not null default '';
alter table contract_tracking add column if not exists opening_set_by uuid references users(id) on delete set null;
alter table contract_tracking add column if not exists opening_set_at timestamptz;
alter table quote_tracking    add column if not exists opening_paid   numeric(14,2) not null default 0;
alter table quote_tracking    add column if not exists opening_note   text not null default '';
alter table quote_tracking    add column if not exists opening_set_by uuid references users(id) on delete set null;
alter table quote_tracking    add column if not exists opening_set_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'contract_tracking_opening_chk') then
    alter table contract_tracking add constraint contract_tracking_opening_chk check (opening_paid >= 0 and length(opening_note) <= 500);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'quote_tracking_opening_chk') then
    alter table quote_tracking add constraint quote_tracking_opening_chk check (opening_paid >= 0 and length(opening_note) <= 500);
  end if;
end $$;

-- 4) الأرصدة: المصدر الوحيد لكل الشاشات والتقارير (النسخة المعتمدة الحالية فقط)
create or replace view contract_balances as
with cur as (
  select distinct on (d.root_id) d.root_id, d.id as doc_id, d.client_id, d.serial_number, d.subtotal, d.vat_rate
    from documents d where d.doc_type = 'contract' and d.status = 'confirmed'
   order by d.root_id, d.revision desc
), claims as (
  select i.contract_root_id as root_id, sum(i.amount) as claimed
    from invoices i where i.contract_root_id is not null and i.quote_root_id is null group by 1
), receipts as (
  select i.contract_root_id as root_id, sum(p.amount) as received
    from payments p join invoices i on i.id = p.invoice_id
   where i.contract_root_id is not null and i.quote_root_id is null group by 1
), x as (
  select c.root_id, c.doc_id, c.client_id, c.serial_number, coalesce(t.state, 'active') as state,
         c.subtotal as value_net, c.vat_rate, round(c.subtotal * (1 + c.vat_rate / 100), 2) as billable,
         coalesce(cl.claimed, 0) as claimed, coalesce(r.received, 0) as received, coalesce(t.opening_paid, 0) as opening_paid,
         coalesce(t.opening_note, '') as opening_note, t.installments_total
    from cur c left join contract_tracking t on t.root_id = c.root_id
    left join claims cl on cl.root_id = c.root_id left join receipts r on r.root_id = c.root_id
)
select root_id, doc_id, client_id, serial_number, state, value_net, vat_rate, billable, claimed, received, opening_paid, opening_note,
       received + opening_paid as settled,
       greatest(billable - received - opening_paid, 0) as outstanding,
       greatest(received + opening_paid - billable, 0) as credit,
       case when received + opening_paid >= billable then 'paid' when received + opening_paid > 0 then 'partial' else 'unpaid' end as payment,
       installments_total,
       case when installments_total >= 2 then
         case when billable <= 0 then installments_total
              else least(installments_total, floor((received + opening_paid) * installments_total / billable + 0.000001))::int end
       end as installments_covered
  from x;

create or replace view quote_balances as
with cur as (
  select distinct on (d.root_id) d.root_id, d.id as doc_id, d.client_id, d.serial_number, d.subtotal, d.vat_rate, d.total
    from documents d where d.doc_type = 'quote' and d.status = 'confirmed'
   order by d.root_id, d.revision desc
), claims as (
  select i.quote_root_id as root_id, sum(i.amount) as claimed from invoices i where i.quote_root_id is not null group by 1
), receipts as (
  select i.quote_root_id as root_id, sum(p.amount) as received
    from payments p join invoices i on i.id = p.invoice_id where i.quote_root_id is not null group by 1
), x as (
  select c.root_id, c.doc_id, c.client_id, c.serial_number, coalesce(q.status, 'prepared') as quote_status,
         c.subtotal as value_net, c.vat_rate, c.total as billable,
         coalesce(cl.claimed, 0) as claimed, coalesce(r.received, 0) as received, coalesce(q.opening_paid, 0) as opening_paid,
         coalesce(q.opening_note, '') as opening_note
    from cur c left join quote_tracking q on q.root_id = c.root_id
    left join claims cl on cl.root_id = c.root_id left join receipts r on r.root_id = c.root_id
)
select root_id, doc_id, client_id, serial_number, quote_status, value_net, vat_rate, billable, claimed, received, opening_paid, opening_note,
       received + opening_paid as settled,
       greatest(billable - received - opening_paid, 0) as outstanding,
       greatest(received + opening_paid - billable, 0) as credit,
       case when received + opening_paid >= billable then 'paid' when received + opening_paid > 0 then 'partial' else 'unpaid' end as payment
  from x;

-- 5) مرة واحدة: تصنيف المطالبات القديمة
do $$ begin
  if exists (select 1 from data_migrations where name = '058_payment_ledger') then return; end if;

  -- (أ) المطالبات القديمة: عرض السعر شامل الضريبة دائماً. مطالبة العقد: ≈ قيمته + الضريبة = شاملة؛ لا تتجاوز قيمته بلا ضريبة
  --     ومجموع مطالبات العقد كلها لا يتجاوزها = بلا ضريبة (vat 0)؛ وغير ذلك = شاملة بنسبة العقد (الافتراضي)
  with inv as (
    select i.id, i.amount, i.quote_root_id, i.contract_root_id, c.subtotal, c.vat_rate,
           (select sum(i2.amount) from invoices i2 where i2.contract_root_id = i.contract_root_id and i2.quote_root_id is null) as contract_claimed
      from invoices i
      left join lateral (select d.subtotal, d.vat_rate from documents d where d.root_id = i.contract_root_id
                          order by (d.status = 'confirmed') desc, d.revision desc limit 1) c on i.contract_root_id is not null
     where i.net_amount is null
  )
  update invoices i set vat_rate = case
      when inv.quote_root_id is null and inv.contract_root_id is not null and inv.vat_rate > 0
           and abs(inv.amount - round(inv.subtotal * (1 + inv.vat_rate / 100), 2)) <= 0.05 then inv.vat_rate
      when inv.quote_root_id is null and inv.contract_root_id is not null and inv.vat_rate > 0
           and inv.amount <= inv.subtotal + 0.005 and inv.contract_claimed <= inv.subtotal + 0.005 then 0
      else invoice_default_vat_rate(inv.quote_root_id, inv.contract_root_id) end
    from inv where inv.id = i.id;


  insert into data_migrations (name) values ('058_payment_ledger');
end $$;

-- احتياط: أي مطالبة بقيت بلا تقسيم تأخذ الافتراضي، ثم تصبح الأعمدة إلزامية
update invoices set vat_rate = null where net_amount is null;
alter table invoices alter column net_amount set not null;
alter table invoices alter column vat_rate   set not null;
alter table invoices alter column vat_amount set not null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'invoices_vat_split_chk') then
    alter table invoices add constraint invoices_vat_split_chk
      check (vat_rate >= 0 and vat_rate <= 100 and net_amount >= 0 and vat_amount >= 0 and net_amount + vat_amount = amount);
  end if;
end $$;

-- 6) صلاحية «المسدَّد خارج النظام» للمدير (يملك كل الصلاحيات أصلاً، وتُكتب صراحةً كي تظهر في مصفوفة الأدوار)
update roles set permissions = array(select distinct p from unnest(permissions || array['payments.opening']) p order by p)
 where is_admin and not ('payments.opening' = any(permissions));
