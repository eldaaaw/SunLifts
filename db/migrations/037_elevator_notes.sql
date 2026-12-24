-- ترحيل 037: ملاحظات داخلية لكل مصعد (خصوصياته وما يلزم معرفته عند الصيانة). آمن لو أُعيد تشغيله.
alter table elevators add column if not exists notes text not null default '';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'elevators_notes_len') then
    alter table elevators add constraint elevators_notes_len check (length(notes) <= 4000);
  end if;
end $$;
