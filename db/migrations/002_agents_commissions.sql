-- ترحيل 002: المناديب والعمولات وتوقيع المدير الفني.
-- شغّله مرة واحدة على قاعدة موجودة (آمن إن أُعيد تشغيله).

-- =====================================================================
-- المناديب والعمولات + توقيع المدير الفني   (الإصدار 2)
--  - العمولة داخلية (لا تُطبع في العقد) فلا تخضع لقفل الوثائق المعتمدة، وتُعدَّل في أي وقت.
--  - مفتاحها root_id (سلسلة العقد بمراجعاتها): تبقى كما هي عند إنشاء مراجعة جديدة،
--    ومبلغها يُحسب دائماً من قيمة النسخة المعتمدة الحالية × النسبة.
--  - التسليم سجل دفعات: يمكن تسليم جزء الآن والباقي لاحقاً، والرصيد = العمولة − المسلَّم.
-- =====================================================================
create table if not exists agents (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  phone           text,
  default_percent numeric(5,2) check (default_percent between 0 and 100),
  notes           text,
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);

create table if not exists commissions (
  root_id    uuid primary key references documents(id) on delete cascade,
  agent_id   uuid not null references agents(id),
  percent    numeric(5,2) not null check (percent between 0 and 100),
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists commissions_agent_idx on commissions (agent_id);

create table if not exists commission_payments (
  id         uuid primary key default gen_random_uuid(),
  root_id    uuid not null references commissions(root_id) on delete cascade,
  amount     numeric(14,2) not null check (amount > 0),
  paid_on    date not null default ((now() at time zone 'Asia/Riyadh')::date),
  note       text,
  created_at timestamptz not null default now()
);
create index if not exists commission_payments_root_idx on commission_payments (root_id);

-- توقيع المدير الفني: من إعدادات المنشأة (لا قيمة افتراضية: التثبيت الجديد بلا توقيع حتى يُرفع)
alter table company_settings add column if not exists tech_manager_name   text;
alter table company_settings add column if not exists tech_signature_url  text;

alter table agents              enable row level security;
alter table commissions         enable row level security;
alter table commission_payments enable row level security;
