-- ترحيل 045: مورد التركيبة (فاتورة التركيبة من مورد واحد). آمن لو أُعيد تشغيله.
--  - installations.supplier_name، وnull = غير محدد. المورد بيانات شراء: يظهر لمن يرى التكلفة فقط كأسعار الموردين في مكتبة البنود.
--  - قاعدة طُبّقت عليها نسخة سابقة من هذا الترحيل (المورد على كل بند): يُرفع المورد إلى التركيبة إن اتفقت عليه بنودها، ثم يُحذف عمود البند.

alter table installations add column if not exists supplier_name varchar(255);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'installations_supplier_len') then
    alter table installations add constraint installations_supplier_len check (supplier_name is null or length(btrim(supplier_name)) > 0);
  end if;
  if exists (select 1 from information_schema.columns where table_name = 'installation_items' and column_name = 'supplier_name') then
    update installations i set supplier_name = x.s
      from (select s.installation_id, min(it.supplier_name) s
              from installation_stages s join installation_items it on it.stage_id = s.id
             group by s.installation_id
            having count(distinct it.supplier_name) = 1 and count(*) = count(it.supplier_name)) x
     where x.installation_id = i.id and i.supplier_name is null;
    alter table installation_items drop column supplier_name;
  end if;
end $$;
