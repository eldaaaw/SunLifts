#!/usr/bin/env bash
# يختبر أن آخر نسخة احتياطية تُستعاد فعلاً: يستعيدها في قاعدة مؤقتة ويقارن ثم يحذفها. لا يمسّ القاعدة الحية.
# النسخة التي لم تُجرَّب استعادتها لا يُعتمد عليها: شغّله دورياً (setup-cron.sh يجدوله أسبوعياً).
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

dir="$(backup_dir)"
if [ -n "${1:-}" ]; then latest="$1"; else latest="$(find "$dir/daily" -name 'elevator-*.dump' -type f 2> /dev/null | sort | tail -n1 || true)"; fi
[ -n "$latest" ] && [ -s "$latest" ] || die "لا توجد نسخة احتياطية لاختبارها. شغّل ./backup.sh أولاً"

db="elevator_restore_test"; trap 'drop_db "$db"' EXIT
log "اختبار استعادة: $(basename "$latest")"
fresh_db "$db"
dbx pg_restore -U elevator -d "$db" --no-owner --no-privileges --exit-on-error < "$latest" || die "فشلت استعادة النسخة التجريبية: النسخة غير صالحة!"

docs="$(dbpsql -d "$db" -c 'select count(*) from documents')"
live="$(dbpsql -d elevator -c 'select count(*) from documents')"
if [ "$live" -gt 0 ] && [ "$docs" -eq 0 ]; then die "النسخة بلا وثائق بينما القاعدة الحية فيها $live!"; fi
log "نجح الاختبار: النسخة تحوي $docs وثيقة (الحية الآن: $live). النسخة قابلة للاستعادة."
