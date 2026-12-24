#!/usr/bin/env bash
# ينقل بياناتك من Supabase إلى القاعدة المحلية: ./migrate-from-supabase.sh
# الأمان: يقرأ فقط من Supabase، ويستعيد في قاعدة جديدة ويقارن عدد صفوف كل جدول، ثم يبدّلها بالحية.
# إن لم تتطابق الأعداد يتوقف ولا يمسّ النظام الحالي.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

url="${SUPABASE_DB_URL:-}"; force=""
for a in "$@"; do case "$a" in --force) force=1 ;; postgres*://*) url="$a" ;; *) die "وسيط غير معروف: $a" ;; esac; done
if [ -z "$url" ]; then
  echo "الصق رابط الاتصال بقاعدة Supabase (Session pooler) ثم Enter. لن يظهر ما تكتبه:"
  read -rs url; echo
fi
url="$(printf '%s' "$url" | tr -d '[:space:]')"
case "$url" in postgres://*|postgresql://*) ;; *) die "الرابط يجب أن يبدأ بـ postgresql:// (انسخه من Supabase: Connect ثم Session pooler)" ;; esac

local_docs="$(dbpsql -d elevator -c 'select count(*) from documents')"
if [ "$local_docs" -gt 0 ] && [ -z "$force" ]; then
  die "القاعدة المحلية فيها $local_docs وثيقة. النقل يستبدلها ببيانات Supabase. إن كنت متأكداً أعد التشغيل مع --force (وتُؤخذ نسخة أمان أولاً)"
fi

log "١) فحص الاتصال بـ Supabase (قراءة فقط)"
src_docs="$(dbx psql "$url" -v ON_ERROR_STOP=1 -qAt -c 'select count(*) from public.documents' 2> /tmp/elevator-migrate-conn.err)" \
  || { cat /tmp/elevator-migrate-conn.err >&2; die "تعذّر الاتصال أو قراءة جدول documents. تحقق من كلمة المرور في الرابط، واستعمل رابط Session pooler"; }
log "   وثائق Supabase: $src_docs"

if [ "$local_docs" -gt 0 ]; then log "   أخذ نسخة أمان من القاعدة المحلية"; "$HERE/backup.sh" || die "تعذّرت نسخة الأمان"; fi

dir="$(backup_dir)"; mkdir -p "$dir"; dump="$dir/supabase-migration-$(date +%Y%m%d-%H%M%S).dump"
log "٢) تنزيل نسخة من مخطط public في Supabase إلى $dump"
if ! dbx pg_dump "$url" --schema=public --no-owner --no-privileges -Fc > "$dump"; then rm -f "$dump"; die "فشل تنزيل البيانات من Supabase"; fi
[ -s "$dump" ] || die "الملف المنزَّل فارغ"

log "٣) الاستعادة في قاعدة جديدة (النظام الحالي لم يُمسّ)"
fresh_db elevator_new
restore_log="$dir/supabase-migration-restore.log"
dbx pg_restore -U elevator -d elevator_new --no-owner --no-privileges < "$dump" 2> "$restore_log" || true
# «schema "public" already exists» خطأ غير مؤثر دائم الظهور (pg_dump يكتب CREATE SCHEMA وقاعدتنا الجديدة فيها public أصلاً)
errs="$(grep 'error:' "$restore_log" | grep -vc 'schema "public" already exists' || true)"
if [ "$errs" -gt 0 ]; then warn "ظهرت $errs رسالة خطأ أثناء الاستعادة (غالباً صلاحيات خاصة بـ Supabase وهي غير مؤثرة). سنتحقق بالمقارنة. التفاصيل: $restore_log"; fi

log "٤) مقارنة عدد صفوف كل جدول وبنية القاعدة (Supabase ↔ المحلية الجديدة)"
declare -A srcc newc
while IFS='|' read -r t c; do [ -n "$t" ] && srcc["$t"]="$c"; done < <(dbx psql "$url" -qAt -c "$COUNTS_SQL")
while IFS='|' read -r t c; do [ -n "$t" ] && newc["$t"]="$c"; done < <(dbpsql -d elevator_new -c "$COUNTS_SQL")
bad=0
printf '   %-24s %12s %12s\n' "الجدول" "Supabase" "المحلية"
for t in "${!srcc[@]}"; do
  n="${newc[$t]:-غائب}"; mark=""
  if [ "${srcc[$t]}" != "$n" ]; then mark="  ✗ لا يتطابق"; bad=1; fi
  printf '   %-24s %12s %12s%s\n' "$t" "${srcc[$t]}" "$n" "$mark"
done | sort
for t in "${!srcc[@]}"; do [ "${srcc[$t]}" = "${newc[$t]:-x}" ] || bad=1; done
src_shape="$(dbx psql "$url" -qAt -c "$SHAPE_SQL")"; new_shape="$(dbpsql -d elevator_new -c "$SHAPE_SQL")"
if [ "$src_shape" != "$new_shape" ]; then bad=1; warn "بنية القاعدة (جداول/مشغّلات/دوال) لا تتطابق:"; diff <(printf '%s\n' "$src_shape") <(printf '%s\n' "$new_shape") >&2 || true; fi
if [ "$bad" -ne 0 ]; then drop_db elevator_new; die "المقارنة فشلت. لم يتغير شيء في النظام الحالي. أرسل لي هذا الخرج."; fi
log "   كل الجداول متطابقة"

log "٥) تحديث بنية القاعدة إلى آخر إصدار للتطبيق (ترحيلات آمنة)"
apply_migrations elevator_new

log "٦) التبديل"
swap_in elevator_new
log "تم نقل البيانات ($src_docs وثيقة). القاعدة السابقة (الفارغة غالباً) محفوظة باسم $OLD_DB (احذفها لاحقاً بـ ./cleanup-old.sh)"
log "تذكير: Supabase لم يتغير فيه شيء. أبقِه كما هو أسبوعاً على الأقل ثم أوقفه بعد التأكد."
