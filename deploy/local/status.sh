#!/usr/bin/env bash
# حالة النظام بنظرة واحدة: ./status.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
dir="$(backup_dir)"; port="$(env_get APP_PORT 3000)"; now="$(date +%s)"; issues=0
flag() { printf '  ⚠  %s\n' "$*"; issues=$((issues + 1)); }

echo "== الحاويات =="
compose ps --format 'table {{.Service}}\t{{.State}}\t{{.Status}}' 2> /dev/null || compose ps
id="$(compose ps -q app 2> /dev/null || true)"
st="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id" 2> /dev/null || echo none)"
[ "$st" = "healthy" ] || flag "التطبيق غير سليم (الحالة: $st). السجلات: docker compose logs --tail 80 app"

echo; echo "== أسرار التوقيع =="
for k in "${SIGNING_SECRETS[@]}"; do
  [ -n "$(env_get "$k")" ] || flag "$k غير موجود في .env: التطبيق لا يعمل بدونه. شغّل ./update.sh --no-pull لتوليده"
done
echo "  SESSION_SECRET، RENDER_SECRET، LINK_SECRET (مستقلة)"
[ -n "$(env_get APP_DB_PASSWORD)" ] || flag "APP_DB_PASSWORD غير موجود في .env: التطبيق لا يتصل بالقاعدة بدونه. شغّل ./update.sh --no-pull"
users="$(dbpsql -d elevator -c 'select count(*) from users' 2> /dev/null || echo '?')"
[ "$users" != "0" ] || flag "لا يوجد أي مستخدم: لا أحد يستطيع الدخول. شغّل ./create-tenant.sh"

echo; echo "== مخزن الملفات =="
drv="$(env_get STORAGE_DRIVER postgres)"
if [ "$drv" = "s3" ]; then
  # فحص حي صريح (لا يدخل في فحص الحاوية الدوري): HEAD على مفتاح فحص؛ 200 أو 404 = اعتماد سليم ووصول
  if compose exec -T app node -e "fetch('http://localhost:3000/api/health?storage=1').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" > /dev/null 2>&1; then
    echo "  S3/R2: متصل ($(env_get S3_BUCKET))"
  else flag "تعذّر الوصول إلى مخزن الملفات S3/R2 (تحقق من S3_* في .env وصلاحيات الرمز). السجلات: docker compose logs --tail 80 app"; fi
else echo "  داخل القاعدة (STORAGE_DRIVER=postgres): الملفات ضمن النسخ الاحتياطي"; fi
pending="$(dbpsql -d elevator -c "select count(*) from storage_gc where delete_after < now() - interval '2 hours'" 2> /dev/null || echo "?")"
[ "$pending" = "0" ] || [ "$pending" = "?" ] || flag "$pending ملفاً في طابور التنظيف متأخراً أكثر من ساعتين (./storage-gc.sh)"

echo; echo "== العنوان =="
ip="$(hostname -I 2> /dev/null | awk '{print $1}')"
echo "  داخل المكتب: http://${ip:-<عنوان-الجهاز>}:$port"

echo; echo "== البيانات =="
if out="$(dbpsql -d elevator -c "select (select count(*) from documents where doc_type='contract' and status='confirmed') || ' عقد معتمد، ' || (select count(*) from documents where doc_type='quote' and status='confirmed') || ' عرض سعر معتمد، ' || (select count(*) from documents where status='draft') || ' مسودة، حجم القاعدة ' || pg_size_pretty(pg_database_size('elevator'))" 2> /dev/null)"; then
  echo "  $out"
else flag "تعذّرت قراءة القاعدة"; fi

echo; echo "== النسخ الاحتياطي =="
if [ -f "$dir/.last_ok" ]; then
  age=$(( (now - $(cat "$dir/.last_ok")) / 3600 ))
  echo "  آخر نسخة ناجحة قبل ${age} ساعة: $(cat "$dir/.last_file" 2> /dev/null)"
  [ "$age" -le 26 ] || flag "لم تُؤخذ نسخة منذ أكثر من 26 ساعة! تحقق من الجدولة: ./setup-cron.sh"
else flag "لا توجد نسخة احتياطية بعد! شغّل ./backup.sh"; fi
if [ -n "$(env_get RCLONE_REMOTE '')" ]; then
  if [ -f "$dir/.last_offsite_ok" ] && [ $(( (now - $(cat "$dir/.last_offsite_ok")) / 3600 )) -le 36 ]; then echo "  نسخة خارج المكتب: سليمة"
  else flag "لا توجد نسخة خارج المكتب حديثة (RCLONE_REMOTE مضبوط لكن الرفع لا ينجح)"; fi
else echo "  نسخة خارج المكتب: غير مفعّلة (يُنصح بتفعيلها: RCLONE_REMOTE في .env)"; fi

echo; echo "== المساحة =="
for p in "$dir" /var/lib/docker; do
  [ -d "$p" ] || continue
  used="$(df --output=pcent "$p" | tail -n1 | tr -dc '0-9')"
  echo "  $p: مستخدم ${used}%"
  [ "$used" -lt 85 ] || flag "المساحة في $p شبه ممتلئة (${used}%)"
done

echo
if [ "$issues" -eq 0 ]; then echo "الخلاصة: كل شيء سليم ✓"; else echo "الخلاصة: $issues تنبيه (انظر ⚠ أعلاه)"; fi
