-- المهام (بأسلوب تذكيرات Apple): موعد استحقاق، ومسؤول واحد أو أكثر، ومهام فرعية لكل منها مسؤول اختياري،
-- وربط اختياري بعميل أو بعقد. آمن لو أُعيد تشغيله.
create table if not exists tasks (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  notes          text not null default '',
  due_date       date not null,
  due_time       time,                                    -- اختياري: بلا وقت = طوال اليوم
  high_priority  boolean not null default false,
  client_id      uuid references clients(id) on delete set null,
  -- العقد بكل مراجعاته (root_id)؛ بلا مفتاح خارجي لأن root_id يتكرر بين المراجعات، ويُفرَّغ عند حذف العقد نهائياً
  contract_root  uuid,
  done_at        timestamptz,
  done_by        uuid references users(id) on delete set null,
  created_by     uuid references users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists tasks_open_idx on tasks (due_date, due_time) where done_at is null;
create index if not exists tasks_done_idx on tasks (done_at desc) where done_at is not null;
alter table tasks enable row level security;

create table if not exists task_assignees (
  task_id  uuid not null references tasks(id) on delete cascade,
  user_id  uuid not null references users(id) on delete cascade,
  primary key (task_id, user_id)
);
create index if not exists task_assignees_user_idx on task_assignees (user_id);
alter table task_assignees enable row level security;

create table if not exists task_subtasks (
  id           uuid primary key default gen_random_uuid(),
  task_id      uuid not null references tasks(id) on delete cascade,
  title        text not null,
  position     int  not null default 0,
  assignee_id  uuid references users(id) on delete set null,
  done_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists task_subtasks_task_idx on task_subtasks (task_id, position);
create index if not exists task_subtasks_assignee_idx on task_subtasks (assignee_id) where assignee_id is not null;
alter table task_subtasks enable row level security;
