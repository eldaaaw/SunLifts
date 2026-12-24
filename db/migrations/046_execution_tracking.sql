-- ترحيل 046: متابعة تنفيذ العروض المعمَّدة (التنفيذ). آمن لو أُعيد تشغيله.
--  - executions: سجل التنفيذ لكل عرض معمَّد (صف أصله)، ومعه المراجعة المعتمدة التي أُخذت منها البنود (source_doc_id).
--  - execution_tasks: بند تنفيذ لكل صنف في العرض (بمرحلته من «إدراج تركيبة جاهزة»): الحالة والنسبة والملاحظات.
--    أصناف العرض المعتمد مقفلة (trg_guard_items)، فالتنفيذ جدول مستقل. إن عُدِّل العرض بمراجعة جديدة تُطابَق البنود
--    بالمرحلة والاسم والوحدة فتبقى حالتها، وما لم يعد في العرض يُعلَّم orphaned ولا يُحذف (لا تضيع ملاحظاته).
--  - execution_visits: زيارات التركيب (تظهر في تقويم الزيارات بلون مميز). مستقلة عن monthly_visits التي يولّدها
--    المولّد شهرياً لكل عقد (زيارة واحدة في الشهر وقيود الجمعة)، فزيارة التركيب نوع آخر لا يُخلط بها.

create table if not exists executions (
  quote_root_id uuid primary key references documents(id) on delete cascade,
  source_doc_id uuid references documents(id) on delete set null,
  started_by    uuid references users(id) on delete set null,
  started_at    timestamptz not null default now()
);

create table if not exists execution_tasks (
  id            uuid primary key default gen_random_uuid(),
  quote_root_id uuid not null references executions(quote_root_id) on delete cascade,
  position      integer not null,
  section       text,
  description   text not null,
  unit          text not null,
  quantity      numeric(12,2) not null,
  status        text not null default 'pending'
                check (status in ('pending','ordered','supplied','installed','tested','operational','failed')),
  completion    smallint not null default 0 check (completion between 0 and 100),
  notes         text not null default '' check (length(notes) <= 2000),
  orphaned      boolean not null default false,
  updated_by    uuid references users(id) on delete set null,
  updated_at    timestamptz not null default now(),
  created_at    timestamptz not null default now()
);
create index if not exists execution_tasks_quote_idx on execution_tasks (quote_root_id, orphaned, position);

create table if not exists execution_visits (
  id            uuid primary key default gen_random_uuid(),
  quote_root_id uuid not null references executions(quote_root_id) on delete cascade,
  visit_date    date not null,
  note          text not null default '' check (length(note) <= 500),
  status        text not null default 'scheduled' check (status in ('scheduled','done')),
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists execution_visits_date_idx on execution_visits (visit_date);

alter table executions       enable row level security;
alter table execution_tasks  enable row level security;
alter table execution_visits enable row level security;
