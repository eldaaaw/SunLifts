#!/usr/bin/env bash
# استعادة القاعدة من نسخة احتياطية: ./restore.sh ملف.dump
# آمن: يأخذ نسخة قبل الاستعادة، ويستعيد في قاعدة جديدة ويفحصها، ثم يبدّلها بالحية.
# القاعدة القديمة تبقى باسم elevator_old_... للتراجع إلى أن تحذفها بـ ./cleanup-old.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

file="${1:-}"; yes="${2:-}"
[ -n "$file" ] && [ -s "$file" ] || die "الاستخدام: ./restore.sh مسار-النسخة.dump"
file="$(cd "$(dirname "$file")" && pwd)/$(basename "$file")"

if [ "$yes" != "--yes" ]; then
  echo "سيُستبدل محتوى النظام الحالي بمحتوى النسخة: $file"
  read -r -p "للتأكيد اكتب RESTORE ثم Enter: " ans
  [ "$ans" = "RESTORE" ] || die "أُلغيت العملية"
fi

log "١) نسخة أمان قبل الاستعادة"
"$HERE/backup.sh" || die "تعذّرت نسخة الأمان؛ أُوقفت الاستعادة"

log "٢) الاستعادة في قاعدة جديدة (القاعدة الحية لم تُمسّ بعد)"
fresh_db elevator_new
if ! dbx pg_restore -U elevator -d elevator_new --no-owner --no-privileges --exit-on-error < "$file"; then
  drop_db elevator_new; die "فشلت الاستعادة (النسخة تالفة أو غير متوافقة). لم يتغير شيء في النظام."
fi
docs="$(dbpsql -d elevator_new -c 'select count(*) from documents')"
log "٣) فحص: النسخة تحوي $docs وثيقة"
apply_migrations elevator_new      # لو كانت النسخة أقدم من التطبيق الحالي

log "٤) التبديل"
swap_in elevator_new
log "تمت الاستعادة. القاعدة السابقة محفوظة باسم $OLD_DB (احذفها لاحقاً بـ ./cleanup-old.sh)"
