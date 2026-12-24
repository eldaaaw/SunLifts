#!/usr/bin/env bash
# يجدول: نسخة احتياطية يومياً 02:00، واختبار استعادة أسبوعياً (الأحد 03:30)، وتوليد الزيارات وكنس ملفات التخزين كل ساعة. آمن لو أُعيد تشغيله.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
command -v crontab > /dev/null || die "الأمر crontab غير موجود (ثبّته: sudo apt install cron)"
dir="$(backup_dir)"; mkdir -p "$dir"
cur="$(crontab -l 2> /dev/null | grep -v '# elevator-' || true)"
{
  [ -n "$cur" ] && printf '%s\n' "$cur"
  printf '0 2 * * * %s/backup.sh >> %s/cron.log 2>&1 # elevator-backup\n' "$HERE" "$dir"
  printf '30 3 * * 0 %s/restore-test.sh >> %s/cron.log 2>&1 # elevator-restore-test\n' "$HERE" "$dir"
  printf '5 * * * * /bin/bash "%s/generate-visits.sh" >> "%s/cron.log" 2>&1 # elevator-visits\n' "$HERE" "$dir"
  printf '35 * * * * /bin/bash "%s/storage-gc.sh" >> "%s/cron.log" 2>&1 # elevator-storage-gc\n' "$HERE" "$dir"
} | crontab -
log "تمت الجدولة. السجل: $dir/cron.log"
crontab -l | grep '# elevator-'
