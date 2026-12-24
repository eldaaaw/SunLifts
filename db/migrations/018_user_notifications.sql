-- إشعارات شخصية مخزّنة لحدث وقع (مثل «أُنجزت مهمة أسندتَها»)، بخلاف تنبيهات العقود والعروض المحسوبة لحظياً.
-- تُعرض في صفحة الإشعارات وتُحسب في عدّاد الجرس حتى تُقرأ. آمن لو أُعيد تشغيله.
create table if not exists user_notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  kind        text not null,                -- مثل task.done
  ref_id      uuid,                         -- الكيان المعني (المهمة)، لسحب الإشعار إن تراجع الفاعل
  actor_id    uuid references users(id) on delete set null,
  title       text not null,
  href        text not null default '',
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists user_notifications_user_idx on user_notifications (user_id, created_at desc);
create index if not exists user_notifications_unread_idx on user_notifications (user_id) where read_at is null;
create index if not exists user_notifications_ref_idx on user_notifications (kind, ref_id) where ref_id is not null;
alter table user_notifications enable row level security;
