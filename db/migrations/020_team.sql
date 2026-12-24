-- فريق العمل. آمن لو أُعيد تشغيله.
-- 1) جوال الموظف وتخصصه (مهندس / فني / إدارة) على حسابه، لدليل «فريق العمل».
--    صلاحية team.view تُمنح لكل الأدوار مرة واحدة عند إضافة العمودين (update.sh يعيد تشغيل الترحيلات، فلا يعود ما أزاله المدير)
do $$
begin
  if not exists (select 1 from information_schema.columns where table_name = 'users' and column_name = 'phone') then
    alter table users add column phone text not null default '';
    alter table users add column specialty text check (specialty is null or specialty in ('engineer', 'technician', 'admin'));
    update roles set permissions = array(select distinct unnest(permissions || array['team.view']));
  end if;
end $$;

-- 2) فرق العمل: لكل فريق اسم ومشرف (اختياري) وأعضاء، ولكل عضو دوره داخل الفريق («فني ميكانيكا»…)
create table if not exists work_teams (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (length(btrim(name)) between 1 and 80),
  supervisor_id  uuid references users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
alter table work_teams enable row level security;

create table if not exists work_team_members (
  team_id    uuid not null references work_teams(id) on delete cascade,
  user_id    uuid not null references users(id) on delete cascade,
  team_role  text not null default '' check (length(team_role) <= 60),
  position   integer not null default 0,
  primary key (team_id, user_id)
);
create index if not exists work_team_members_user_idx on work_team_members (user_id);
alter table work_team_members enable row level security;
