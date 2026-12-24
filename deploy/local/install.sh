#!/usr/bin/env bash
# تثبيت النظام على السيرفر المحلي (أول مرة): ./install.sh
# ينشئ ملف .env بكلمات مرور عشوائية، يبني التطبيق ويشغّله مع القاعدة، ويضبط النسخ الاحتياطي اليومي.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
yes=""; [ "${1:-}" = "--yes" ] && yes=1

command -v docker > /dev/null || die "Docker غير مثبّت. راجع الخطوة 2 في DEPLOY-LOCAL.md"
docker compose version > /dev/null 2>&1 || die "Docker Compose v2 غير متوفر (ثبّت docker-compose-plugin)"
docker info > /dev/null 2>&1 || die "لا صلاحية لتشغيل docker. نفّذ: sudo usermod -aG docker \$USER ثم اخرج وادخل من جديد"
free_gb="$(df --output=avail -BG "$HERE" | tail -n1 | tr -dc '0-9')"
[ "${free_gb:-0}" -ge 8 ] || warn "المساحة الحرة ${free_gb}GB فقط. يُنصح بـ 20GB فأكثر"
mem_mb="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo 2> /dev/null || echo 0)"
[ "${mem_mb:-0}" -ge 3500 ] || warn "الذاكرة ${mem_mb}MB فقط. الموصى به 4GB فأكثر (توليد PDF يحتاجها)"

rand_hex() { openssl rand -hex "$1"; }
if [ -f .env ]; then
  log "ملف .env موجود: لن يُعدَّل (كلمات المرور الحالية باقية)"
else
  user="admin"; pass=""
  if [ -z "$yes" ]; then
    read -r -p "اسم الدخول إلى النظام [admin]: " u; user="${u:-admin}"
    while :; do
      read -rs -p "كلمة مرور الدخول (10 أحرف فأكثر، اتركها فارغة لتوليد واحدة): " p1; echo
      [ -z "$p1" ] && break
      read -rs -p "أعد كتابتها: " p2; echo
      [ "$p1" = "$p2" ] || { echo "غير متطابقتين، أعد المحاولة"; continue; }
      [[ "$p1" =~ ^[A-Za-z0-9._@%+!^*~-]{10,}$ ]] || { echo "10 أحرف فأكثر، حروف وأرقام وبعض الرموز (. _ @ % + ! ^ * ~ -) فقط: بلا مسافات ولا \$ ولا # ولا اقتباس ولا :"; continue; }
      pass="$p1"; break
    done
  fi
  generated=""
  if [ -z "$pass" ]; then pass="$(rand_hex 8)"; generated=1; fi
  cp env.example .env
  sed -i "s|^DB_PASSWORD=.*|DB_PASSWORD=$(rand_hex 16)|; s|^BASIC_AUTH_USER=.*|BASIC_AUTH_USER=$user|; s|^BASIC_AUTH_PASSWORD=.*|BASIC_AUTH_PASSWORD=$pass|" .env
  chmod 600 .env
  log "أُنشئ ملف .env"
  echo
  echo "  ┌────────────────────────────────────────────────────────"
  echo "  │ بيانات الدخول إلى النظام: احفظها الآن في مكان آمن"
  echo "  │ المستخدم: $user"
  echo "  │ كلمة المرور: $pass"
  [ -n "$generated" ] && echo "  │ (مولَّدة تلقائياً. تُقرأ لاحقاً من ملف .env)"
  echo "  └────────────────────────────────────────────────────────"
  echo
fi
# أسرار التوقيع (SESSION_SECRET وRENDER_SECRET وLINK_SECRET): تُولَّد الناقصة فقط، في التثبيت الجديد وعند إعادة التشغيل على .env قديم
ensure_signing_secrets

# القاعدة أولاً: التطبيق يتصل بدور التشغيل elevator_app، والدور يُنشأ في schema.sql ويُفعَّل دخوله هنا قبل تشغيل التطبيق
log "تشغيل القاعدة وتهيئتها"
compose up -d db
wait_schema_ready 420 || die "لم تكتمل تهيئة القاعدة. اقرأ: docker compose logs --tail 80 db"
set_app_role_password

log "بناء التطبيق وتشغيله (أول مرة 5 إلى 15 دقيقة، ويحتاج إنترنتاً لتنزيل الصور والخطوط)"
compose up -d --build
log "انتظار جاهزية النظام..."
wait_app_healthy 420 || die "لم يصبح التطبيق سليماً. اقرأ: docker compose logs --tail 80 app"

# schema.sql أساس كامل (البنية والبيانات الأولية). نطبّق بعده ما استجد من ترحيلات db/migrations كما يفعل update.sh (كلها آمنة لو أُعيدت). بعد جاهزية التطبيق لا قبلها: التطبيق يتصل بالقاعدة عبر الشبكة،
# والقاعدة لا تفتح الشبكة إلا بعد انتهاء تنفيذ schema.sql، أما pg_isready (فحص سلامة القاعدة) فقد ينجح أثناء التنفيذ.
log "تطبيق ترحيلات القاعدة (آمنة لو أُعيدت)"
apply_migrations elevator
set_app_role_password

log "نسخة احتياطية أولى للتحقق من أن النسخ يعمل"
"$HERE/backup.sh"
"$HERE/setup-cron.sh" || warn "تعذّر ضبط الجدولة؛ شغّل ./setup-cron.sh لاحقاً"
echo
"$HERE/status.sh"
echo
log "تم. افتح العنوان أعلاه من أي جهاز في المكتب. الخطوة التالية: نقل بياناتك: ./migrate-from-supabase.sh"
