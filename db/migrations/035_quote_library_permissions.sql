-- ترحيل 035: صلاحيتا المكتبة الجديدتان (catalog.view الوصول للمكتبة، catalog.add إضافة بنود لها). آمن لو أُعيد تشغيله.
--  - الصلاحيات مفاتيح في roles.permissions (لا أعمدة)، فلا تغيير في البنية: يكفي منح المفاتيح الجديدة لمن كان يملك ما يعادلها،
--    فلا يفقد أحد وصولاً كان له:
--      catalog.view لمن يملك catalog.manage أو quotes.edit (كانا يفتحان المكتبة أو منتقيها في العروض)
--      catalog.add  لمن يملك catalog.manage (كان وحده يضيف بنوداً)
--  - مرة واحدة فقط: الترحيلات تُعاد مع كل تحديث، وإعادة المنح كانت ستُلغي ما يوقفه المدير لاحقاً. data_migrations يسجّل ما طُبّق.

create table if not exists data_migrations (name text primary key, applied_at timestamptz not null default now());

do $$
begin
  insert into data_migrations (name) values ('035_quote_library_permissions') on conflict do nothing;
  if found then
    update roles set permissions = array(select distinct unnest(permissions || array['catalog.view']))
     where not is_admin and permissions && array['catalog.manage', 'quotes.edit'];
    update roles set permissions = array(select distinct unnest(permissions || array['catalog.add']))
     where not is_admin and 'catalog.manage' = any(permissions);
  end if;
end $$;
