-- ترحيل 043: سعر البيع لبنود التركيبات (لحساب الربح = إجمالي البيع − إجمالي التكلفة). آمن لو أُعيد تشغيله.
--  - unit_price بالدقة نفسها لـ unit_cost (numeric(14,2))، والبنود الموجودة تبدأ بصفر حتى يُدخل سعرها.
--  - total_price عمود محسوب كـ total_cost تماماً (الكمية × سعر البيع مقرّباً لمنزلتين)، فالمجاميع والربح تُجمع منه بلا كسور عشرية عائمة.

alter table installation_items add column if not exists unit_price numeric(14,2) not null default 0;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'installation_items_unit_price_check') then
    alter table installation_items add constraint installation_items_unit_price_check check (unit_price >= 0);
  end if;
end $$;
alter table installation_items add column if not exists total_price numeric(16,2) generated always as (round(quantity * unit_price, 2)) stored;
