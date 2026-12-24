-- حالة «تم التنفيذ» بدل خيار «تم تنفيذ الأعمال» على العرض المعمّد. آمن لو أُعيد تشغيله.
do $$
declare cname text;
begin
  select con.conname into cname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
   where nsp.nspname = 'public' and rel.relname = 'quote_tracking' and con.contype = 'c'
     and pg_get_constraintdef(con.oid) like '%prepared%';
  if cname is not null then
    execute format('alter table quote_tracking drop constraint %I', cname);
  end if;
end $$;

alter table quote_tracking
  add constraint quote_tracking_status_check
  check (status in ('prepared', 'sent', 'approved', 'executed', 'rejected'));

update quote_tracking
   set status = 'executed',
       status_changed_at = coalesce(executed_at, status_changed_at)
 where status = 'approved' and executed_at is not null;
