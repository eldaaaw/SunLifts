-- ترحيل 049: الفواتير الضريبية (المشتريات والمصروفات) والموردون. آمن لو أُعيد تشغيله.
--  - المورد يُعرف برقمه الضريبي (15 رقماً يبدأ وينتهي بـ 3، صيغة هيئة الزكاة)، فلا يتكرر.
--  - الفاتورة: المبلغ قبل الضريبة يُدخل، والضريبة (15%) والإجمالي يُحسبان ويُخزَّنان كما ظهرا للمستخدم.
--  - لا تتكرر فاتورة بالرقم نفسه للمورد نفسه.
--  - صلاحيات الفواتير الضريبية (purchases.*) تُمنح لدور «محاسب» مرة واحدة فقط (عند إنشاء الجداول أول مرة)،
--    فلا يعيدها الترحيل إن سحبها المدير لاحقاً.
do $$ begin
  if to_regclass('public.purchase_invoices') is null then
    update roles set permissions = array(select distinct unnest(permissions || array['purchases.view','purchases.create','purchases.edit','purchases.delete','purchases.export']))
     where name = 'محاسب';
  end if;
end $$;

create table if not exists suppliers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 200),
  vat_number  text not null unique check (vat_number ~ '^3[0-9]{13}3$'),
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists purchase_invoices (
  id             uuid primary key default gen_random_uuid(),
  supplier_id    uuid not null references suppliers(id) on delete restrict,
  invoice_number text not null check (length(btrim(invoice_number)) between 1 and 60),
  invoice_date   date not null,
  subtotal       numeric(14,2) not null check (subtotal >= 0),
  vat_rate       numeric(5,2)  not null default 15 check (vat_rate >= 0 and vat_rate <= 100),
  vat_amount     numeric(14,2) not null check (vat_amount >= 0),
  total          numeric(14,2) not null check (total = subtotal + vat_amount),
  notes          text not null default '' check (length(notes) <= 500),
  created_by     uuid references users(id) on delete set null,
  updated_by     uuid references users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (supplier_id, invoice_number)
);
create index if not exists purchase_invoices_date_idx on purchase_invoices (invoice_date desc, created_at desc);
create index if not exists suppliers_name_idx on suppliers (name);

alter table suppliers         enable row level security;
alter table purchase_invoices enable row level security;
