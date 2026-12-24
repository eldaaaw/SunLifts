-- ترحيل 038: رقم تسلسلي لكل مصعد (E-1500، E-1501…). آمن لو أُعيد تشغيله.
--  - التسلسل من قاعدة البيانات نفسها (القيمة الافتراضية للعمود): لا يمرّر التطبيق الرقم أبداً عند الإنشاء
--    (ملف العميل، الاعتماد، الاستيراد)، فلا يتكرر ولا يتسابق إنشاءان. الفجوات ممكنة (معاملة تراجعت) ولا تضر.
--  - المصاعد الموجودة تُرقَّم بترتيب إنشائها ثم أسمائها، واحداً واحداً (ترتيب nextval داخل update جماعي غير مضمون).
--  - لا قيد على الصيغة: يبقى ممكناً حفظ رقم قديم بعينه عند الحاجة.

create sequence if not exists elevator_serial_seq start 1500;
alter table elevators add column if not exists serial_number varchar(20);

do $$
declare r record;
begin
  -- ترتيب الإنشاء، ثم المبنى، ثم رقم المصعد في اسمه («مصعد 2» قبل «مصعد 10»): مصاعد المعاملة الواحدة تتشارك وقت الإنشاء
  for r in select id from elevators where serial_number is null
            order by created_at, building_id, length(name_or_number), name_or_number, id loop
    update elevators set serial_number = 'E-' || nextval('elevator_serial_seq') where id = r.id;
  end loop;
end $$;

alter table elevators alter column serial_number set default ('E-' || nextval('elevator_serial_seq'));
alter table elevators alter column serial_number set not null;
alter sequence elevator_serial_seq owned by elevators.serial_number;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'elevators_serial_number_key') then
    alter table elevators add constraint elevators_serial_number_key unique (serial_number);
  end if;
end $$;
