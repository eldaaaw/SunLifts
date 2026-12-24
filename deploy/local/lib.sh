#!/usr/bin/env bash
# أدوات مشتركة لسكربتات السيرفر المحلي (لا تُشغَّل وحدها).
set -Eeuo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
cd "$HERE"

log()  { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
warn() { log "تنبيه: $*" >&2; }
die()  { log "خطأ: $*" >&2; exit 1; }

# قراءة قيمة من .env بلا source (فلا تُنفَّذ أي رموز خاصة): env_get KEY [الافتراضي]
env_get() {
  local key="$1" def="${2:-}" line val
  if [ -f .env ]; then
    line="$(grep -E "^${key}=" .env | tail -n1 || true)"
    if [ -n "$line" ]; then
      val="${line#*=}"
      val="${val%%[[:space:]]#*}"            # يحذف تعليقاً سطرياً بعد مسافة
      val="${val%"${val##*[![:space:]]}"}"   # يحذف المسافات الزائدة في آخرها
      val="${val#\"}"; val="${val%\"}"; val="${val#\'}"; val="${val%\'}"
      printf '%s' "${val:-$def}"; return
    fi
  fi
  printf '%s' "$def"
}

# أسرار التوقيع (lib/secrets.ts): الجلسة، وتوليد PDF داخل السيرفر، وروابط المشاركة الخارجية
SIGNING_SECRETS=(SESSION_SECRET RENDER_SECRET LINK_SECRET)

# يضمن وجود سرّ في .env: إن غاب المفتاح أو كانت قيمته فارغة وُضعت له قيمة عشوائية (64 خانة hex). لا يغيّر قيمة موجودة أبداً.
ensure_env_secret() {
  local key="$1" val tmp
  [ -f .env ] || die "ملف .env غير موجود. شغّل ./install.sh أولاً"
  [ -n "$(env_get "$key")" ] && return 0
  val="$(openssl rand -hex 32)"
  tmp="$(mktemp "$HERE/.env.XXXXXX")"
  if grep -qE "^${key}=" .env; then
    # السطر موجود بقيمة فارغة (كما في env.example): يُستبدل في مكانه
    awk -v k="$key" -v v="$val" 'index($0, k "=") == 1 { print k "=" v; next } { print }' .env > "$tmp"
  else
    cat .env > "$tmp"
    [ -z "$(tail -c1 .env)" ] || echo >> "$tmp"   # الملف لا ينتهي بسطر جديد
    printf '%s=%s\n' "$key" "$val" >> "$tmp"
  fi
  chmod 600 "$tmp"; mv "$tmp" .env
  log "أُضيف سرّ جديد إلى .env: $key"
}
ensure_signing_secrets() { local k; for k in "${SIGNING_SECRETS[@]}"; do ensure_env_secret "$k"; done; ensure_env_secret APP_DB_PASSWORD; }

compose() { docker compose "$@"; }
dbx()     { compose exec -T db "$@"; }                                   # أمر داخل حاوية القاعدة
dbpsql()  { dbx psql -U elevator -v ON_ERROR_STOP=1 -qAt "$@"; }           # psql: بلا ترويسات، فاصل |

# دور التشغيل elevator_app (ترحيل 003): التطبيق يتصل به، لا بالمشرف. كلمة مروره APP_DB_PASSWORD في .env (hex مولَّد).
# ينتظر انتهاء schema.sql في أول تشغيل للقاعدة (الدور من آخر ما يُنشأ فيه)
wait_schema_ready() {
  local timeout="${1:-300}" waited=0
  while [ "$waited" -lt "$timeout" ]; do
    [ "$(dbpsql -d elevator -c "select 1 from pg_roles where rolname = 'elevator_app'" 2> /dev/null)" = "1" ] && return 0
    sleep 3; waited=$((waited + 3))
  done
  return 1
}
# يفعّل دخول الدور بكلمة مروره (يُعاد بعد كل ترحيل؛ آمن لو تكرر). محاولات متكررة: القاعدة تُعاد تشغيلها بعد التهيئة الأولى
set_app_role_password() {
  local pw i; pw="$(env_get APP_DB_PASSWORD)"
  [ -n "$pw" ] || die "APP_DB_PASSWORD غير موجود في .env (شغّل ./update.sh --no-pull لتوليده)"
  case "$pw" in *[!0-9a-f]*) die "APP_DB_PASSWORD يجب أن يكون أرقاماً وحروفاً سداسية (يولّده install.sh)" ;; esac
  for i in $(seq 1 40); do
    dbpsql -d elevator -c "alter role elevator_app with login password '$pw'" > /dev/null 2>&1 && return 0
    sleep 3
  done
  die "تعذّر ضبط كلمة مرور دور التطبيق elevator_app. اقرأ: docker compose logs --tail 80 db"
}

backup_dir() {
  local d; d="$(env_get BACKUP_DIR "$HERE/backups")"
  case "$d" in /*) ;; *) d="$HERE/${d#./}" ;; esac
  printf '%s' "$d"
}

# ينتظر حتى تصبح حاوية التطبيق سليمة (healthy). الوسيط: المهلة بالثواني.
wait_app_healthy() {
  local timeout="${ELEV_HEALTH_TIMEOUT:-${1:-300}}" waited=0 id st   # ELEV_HEALTH_TIMEOUT يقصّر المهلة (للاختبار)
  id="$(compose ps -q app)"
  while [ "$waited" -lt "$timeout" ]; do
    st="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$id" 2>/dev/null || echo none)"
    [ "$st" = "healthy" ] && return 0
    sleep 3; waited=$((waited + 3))
  done
  return 1
}

# عدد صفوف كل جدول في public (للمقارنة بعد النقل): اسم|عدد
# shellcheck disable=SC2034  # يُستعمل من migrate-from-supabase.sh
COUNTS_SQL="select table_name || '|' || (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name"
# بصمة البنية: عدد الجداول والمشغّلات (triggers) والدوال في public
# shellcheck disable=SC2034  # يُستعمل من migrate-from-supabase.sh
SHAPE_SQL="select k from (select 'tables|' || count(*) as k from information_schema.tables where table_schema='public' and table_type='BASE TABLE' union all select 'triggers|' || count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal union all select 'functions|' || count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public') q order by 1"

# قاعدة جديدة فارغة بهذا الاسم (تحذف القديمة بنفس الاسم إن وُجدت)
fresh_db() {
  local n="$1"
  dbpsql -d postgres -c "drop database if exists \"$n\" with (force)" > /dev/null
  dbpsql -d postgres -c "create database \"$n\" owner elevator encoding 'UTF8'" > /dev/null
}
drop_db() { dbpsql -d postgres -c "drop database if exists \"$1\" with (force)" > /dev/null 2>&1 || true; }

# تطبيق كل الترحيلات (db/migrations/*.sql) على قاعدة: كلها آمنة لو أُعيدت
apply_migrations() {
  local db="$1" f n=0
  for f in "$ROOT"/db/migrations/*.sql; do
    [ -e "$f" ] || continue
    dbx psql -U elevator -d "$db" -v ON_ERROR_STOP=1 -q -f - < "$f" > /dev/null || die "فشل تطبيق الترحيل $(basename "$f") على القاعدة $db"
    n=$((n + 1))
  done
  log "طُبّقت $n ترحيلات (آمنة لو أُعيدت)"
}

# يجعل القاعدة الجديدة هي الحية ويحتفظ بالقديمة باسم elevator_old_<الوقت> (للتراجع). يضع الاسم في OLD_DB.
OLD_DB=""
swap_in() {
  local new="$1" ts; ts="$(date +%Y%m%d_%H%M%S)"; OLD_DB="elevator_old_$ts"
  log "إيقاف التطبيق للتبديل..."
  compose stop app > /dev/null
  dbpsql -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname in ('elevator','$new') and pid <> pg_backend_pid()" > /dev/null
  if ! dbpsql -d postgres -c "alter database elevator rename to \"$OLD_DB\"" > /dev/null; then
    compose start app > /dev/null; die "تعذّر تبديل القاعدة. لم يتغير شيء والتطبيق عاد للعمل."
  fi
  if ! dbpsql -d postgres -c "alter database \"$new\" rename to elevator" > /dev/null; then
    dbpsql -d postgres -c "alter database \"$OLD_DB\" rename to elevator" > /dev/null || true
    compose start app > /dev/null; die "تعذّر تبديل القاعدة. أُعيدت القاعدة القديمة والتطبيق عاد للعمل."
  fi
  log "تشغيل التطبيق على القاعدة الجديدة..."
  compose start app > /dev/null
  wait_app_healthy 300 || warn "لم يصبح التطبيق سليماً خلال 5 دقائق. شغّل ./status.sh واقرأ: docker compose logs app"
}
