-- ترحيل 025: ربط الموردين ببنود مكتبة عروض الأسعار (أي مورد يوفّر أي بند). آمن لو أُعيد تشغيله.
--  - علاقة متعددة بمتعددة؛ حذف المورد أو البند يحذف الربط وحده.
--  - للموردين فقط: الخادم يمسح ربط الجهة إن صارت «متعاوناً» (lib/external-contacts.ts).
create table if not exists supplier_catalog_items (
  contact_id      uuid not null references external_contacts(id) on delete cascade,
  catalog_item_id uuid not null references catalog_items(id) on delete cascade,
  primary key (contact_id, catalog_item_id)
);
create index if not exists supplier_catalog_items_item_idx on supplier_catalog_items (catalog_item_id);
alter table supplier_catalog_items enable row level security;
