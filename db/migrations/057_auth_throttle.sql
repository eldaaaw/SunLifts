-- ترحيل 057: حماية الدخول من التخمين في القاعدة بدل ذاكرة العملية (lib/login-throttle.ts). آمن لو أُعيد تشغيله.
--  المفتاح: acct:<الاسم> | dev:<الجهاز>:<المستخدم> | ip:<العنوان الموثوق> | confirm:<المستخدم>
--  failures: الأخطاء المتتالية؛ window_started_at: بداية نافذة العدّ (لدلو العنوان)؛ blocked_until: نهاية القفل الحالي.
--  الصفوف القديمة تُحذف عند كل دخول ناجح (pruneThrottle).
create table if not exists auth_throttle (
  key               text primary key check (length(key) between 1 and 300),
  failures          int not null default 0 check (failures >= 0),
  window_started_at timestamptz not null default now(),
  last_failure_at   timestamptz not null default now(),
  blocked_until     timestamptz
);
create index if not exists auth_throttle_last_failure_idx on auth_throttle (last_failure_at);
alter table auth_throttle enable row level security;
