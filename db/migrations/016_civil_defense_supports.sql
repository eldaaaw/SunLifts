-- مساندة الدفاع المدني: مناوبة 24 ساعة يُرسل لها مندوب إلى مقر الدفاع المدني، ببدل ومستند إثبات اختياري. آمن لو أُعيد تشغيله.
-- يُنشأ الجدول فارغاً (لا تُزرع مواعيد أو أسماء؛ update.sh يعيد تشغيل كل الترحيلات بأمان)
do $$
begin
  if to_regclass('public.civil_defense_supports') is null then
    create table civil_defense_supports (
      id          uuid primary key default gen_random_uuid(),
      shift_date  date not null,
      agent       text not null,
      amount      numeric(12,2) not null default 0,
      paid        boolean not null default false,
      status      text not null default 'scheduled' check (status in ('scheduled', 'done', 'missed')),
      center      text not null default '',
      created_by  uuid references users(id) on delete set null,
      created_at  timestamptz not null default now(),
      updated_at  timestamptz not null default now()
    );
  end if;
end $$;
create index if not exists civil_defense_supports_date_idx on civil_defense_supports (shift_date);
alter table civil_defense_supports enable row level security;

-- مستند الإثبات (واحد لكل مساندة) داخل القاعدة نفسها: يدخل في النسخ الاحتياطي، ويُحذف مع المساندة
create table if not exists civil_defense_proofs (
  support_id  uuid primary key references civil_defense_supports(id) on delete cascade,
  name        text not null,
  mime        text not null,
  size        int  not null,
  data        bytea not null,
  created_at  timestamptz not null default now()
);
alter table civil_defense_proofs enable row level security;
