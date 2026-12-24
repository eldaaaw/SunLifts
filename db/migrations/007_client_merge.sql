-- ترحيل 007: السماح بدمج العملاء المكررين. شغّله مرة واحدة على قاعدة موجودة (آمن إن أُعيد تشغيله).
--
-- كان قفل الوثائق المعتمدة يمنع تغيير أي حقل فيها، ومنه client_id، فلا يمكن نقل وثائق عميل مكرر إلى العميل الصحيح.
-- التعديل: يُسمح بتغيير client_id وحده (مع updated_at) في الوثيقة المعتمدة أو القديمة. أي تعديل آخر يبقى ممنوعاً.
-- لا يغيّر الحذف ولا الاعتماد ولا الاستبدال.

create or replace function guard_documents() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      raise exception 'Document % is locked and cannot be deleted', old.serial_number;
    end if;
    return old;
  end if;

  if old.status = 'draft' then
    return new;                              -- المسودة حرة (تشمل الانتقال draft -> confirmed)
  end if;

  -- المؤكدة: يُسمح فقط بتحويلها إلى superseded دون تغيير أي حقل آخر
  if old.status = 'confirmed' and new.status = 'superseded'
     and (to_jsonb(new) - 'status' - 'superseded_at' - 'updated_at')
       = (to_jsonb(old) - 'status' - 'superseded_at' - 'updated_at') then
    return new;
  end if;

  -- دمج عميلين مكررين (إصدار 7): يُسمح بتغيير client_id وحده في الوثيقة المعتمدة أو القديمة، فلا يتغير فيها أي حقل آخر
  if new.status = old.status
     and (to_jsonb(new) - 'client_id' - 'updated_at') = (to_jsonb(old) - 'client_id' - 'updated_at') then
    return new;
  end if;

  raise exception 'Document % is locked', old.serial_number;
end $$;
