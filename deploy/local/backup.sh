#!/usr/bin/env bash
# نسخة احتياطية: pg_dump مضغوط + تحقق من سلامته + تدوير القديم + رفع اختياري خارج المكتب.
# يُشغَّل يدوياً أو يومياً بالجدولة (./setup-cron.sh).
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

dir="$(backup_dir)"; keep="$(env_get BACKUP_KEEP_DAYS 30)"; remote="$(env_get RCLONE_REMOTE '')"
mkdir -p "$dir/daily" "$dir/monthly"
exec 9> "$dir/.lock"
flock -n 9 || die "نسخة احتياطية أخرى قيد التنفيذ الآن"

ts="$(date +%Y%m%d-%H%M%S)"; out="$dir/daily/elevator-$ts.dump"
n=1; while [ -e "$out" ]; do n=$((n + 1)); out="$dir/daily/elevator-$ts-$n.dump"; done   # نسختان في الثانية نفسها: لا تُستبدل الأولى
tmp="$out.part"
log "بدء النسخ الاحتياطي إلى $out"
if ! dbx pg_dump -U elevator -d elevator -Fc --no-owner > "$tmp"; then rm -f "$tmp"; die "فشل pg_dump"; fi
[ -s "$tmp" ] || { rm -f "$tmp"; die "الملف الناتج فارغ"; }

# تحقق: الملف قابل للقراءة ويحوي بيانات جدول documents (لا ننقله لاسمه النهائي إلا بعد نجاح الفحص)
list="$(dbx pg_restore --list < "$tmp")" || { rm -f "$tmp"; die "النسخة غير قابلة للقراءة (تالفة)"; }
grep -q 'TABLE DATA public documents' <<< "$list" || { rm -f "$tmp"; die "النسخة لا تحوي بيانات documents (تالفة؟)"; }
mv "$tmp" "$out"
log "تمت النسخة: $(du -h "$out" | cut -f1)"

# نسخة شهرية (أول نسخة في كل شهر) وتدوير: اليومية $keep يوماً، والشهرية آخر 12
month_file="$dir/monthly/elevator-$(date +%Y%m).dump"
[ -e "$month_file" ] || cp "$out" "$month_file"
find "$dir/daily" -name 'elevator-*.dump' -type f -mtime +"$keep" -delete
mapfile -t months < <(find "$dir/monthly" -name 'elevator-*.dump' -type f | sort -r)
if [ "${#months[@]}" -gt 12 ]; then rm -f -- "${months[@]:12}"; fi

date +%s > "$dir/.last_ok"; printf '%s\n' "$out" > "$dir/.last_file"

# اختياري: نسخة خارج المكتب (rclone). فشلها لا يُفشل النسخة المحلية لكنه يظهر في ./status.sh
if [ -n "$remote" ]; then
  if command -v rclone > /dev/null && rclone copy "$out" "$remote" --quiet; then
    date +%s > "$dir/.last_offsite_ok"; log "رُفعت نسخة خارج المكتب إلى $remote"
  else
    warn "فشل رفع النسخة خارج المكتب ($remote). النسخة المحلية سليمة."
  fi
fi
