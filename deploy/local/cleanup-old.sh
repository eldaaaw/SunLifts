#!/usr/bin/env bash
# يعرض القواعد القديمة المتبقية بعد الاستعادة/النقل (elevator_old_...) ويحذفها بعد تأكيدك.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
mapfile -t olds < <(dbpsql -d postgres -c "select datname from pg_database where datname like 'elevator\_old\_%' order by 1")
[ "${#olds[@]}" -gt 0 ] || { log "لا توجد قواعد قديمة."; exit 0; }
printf 'قواعد قديمة: %s\n' "${olds[*]}"
if [ "${1:-}" != "--yes" ]; then
  read -r -p "اكتب DELETE لحذفها نهائياً: " ans; [ "$ans" = "DELETE" ] || die "أُلغيت العملية"
fi
for d in "${olds[@]}"; do drop_db "$d"; log "حُذفت $d"; done
