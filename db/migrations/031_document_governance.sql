-- ترحيل 031: حوكمة الوثائق — تجديد العقود، وربط بنود العروض بمكتبة البنود. آمن لو أُعيد تشغيله.
--  - قفل الاعتماد قائم منذ الإصدار الأول: guard_documents يمنع أي تعديل على الوثيقة المعتمدة أو القديمة،
--    وguard_children يمنع تعديل بنودها وبنودها النصية (إلا داخل الحذف النهائي app.purge). وقت القفل = confirmed_at.
--  - renewal_of_contract_id: العقد الذي جُدِّد بهذا العقد (صف أصله documents(id)). بلا ON DELETE: حذف عقد جُدِّد يُرفض
--    برسالة (lib/contract-admin.ts)، لأن «set null» تعديل على العقد المجدَّد المعتمد يرفضه القفل.
--  - document_items.catalog_item_id: بند المكتبة الذي جاء منه السطر. حذف بند المكتبة يُفرِّغ الربط (set null)،
--    وguard_children يسمح بذلك وحده على بنود الوثائق المعتمدة (لا يتغير أي حقل آخر).

alter table documents add column if not exists renewal_of_contract_id uuid references documents(id);
create index if not exists documents_renewal_idx on documents (renewal_of_contract_id) where renewal_of_contract_id is not null;

alter table document_items add column if not exists catalog_item_id uuid references catalog_items(id) on delete set null;
create index if not exists document_items_catalog_idx on document_items (catalog_item_id) where catalog_item_id is not null;

create or replace function guard_children() returns trigger language plpgsql as $$
declare v_status doc_status;
begin
  if coalesce(current_setting('app.purge', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  select status into v_status from documents
   where id = coalesce(new.document_id, old.document_id);
  if v_status is not null and v_status <> 'draft' then
    -- الاستثناء الوحيد: تفريغ ربط بند المكتبة عند حذف البند من المكتبة (لا يغيّر محتوى الوثيقة)
    if tg_op = 'UPDATE' and tg_table_name = 'document_items' and new.catalog_item_id is null and old.catalog_item_id is not null
       and (to_jsonb(new) - 'catalog_item_id') = (to_jsonb(old) - 'catalog_item_id') then
      return new;
    end if;
    raise exception 'Parent document is locked';
  end if;
  return coalesce(new, old);
end $$;
