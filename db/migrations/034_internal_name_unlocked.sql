-- ترحيل 034: الاسم الداخلي قابل للتعديل بعد الاعتماد (تعديل سريع بتأكيد كلمة المرور من صفحة العقد). آمن لو أُعيد تشغيله.
--  - القفل كما هو لكل ما يُطبع: guard_documents يرفض أي تعديل على الوثيقة المعتمدة أو القديمة،
--    والاستثناءات بلا تغيير في المحتوى المطبوع: client_id (دمج العملاء) وinternal_name (داخلي لا يُطبع، انظر stripInternal).

create or replace function guard_documents() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' and coalesce(current_setting('app.purge', true), '') <> 'on' then
      raise exception 'Document % is locked and cannot be deleted', old.serial_number;
    end if;
    return old;
  end if;

  if old.status = 'draft' then
    return new;
  end if;

  if old.status = 'confirmed' and new.status = 'superseded'
     and (to_jsonb(new) - 'status' - 'superseded_at' - 'updated_at')
       = (to_jsonb(old) - 'status' - 'superseded_at' - 'updated_at') then
    return new;
  end if;

  if new.status = old.status
     and (to_jsonb(new) - 'client_id' - 'internal_name' - 'updated_at') = (to_jsonb(old) - 'client_id' - 'internal_name' - 'updated_at') then
    return new;
  end if;

  raise exception 'Document % is locked', old.serial_number;
end $$;
