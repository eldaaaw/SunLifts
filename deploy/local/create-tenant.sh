#!/usr/bin/env bash
# إنشاء منشأة ومديرها الأول: ./create-tenant.sh          (يسأل عن البيانات)
#                           ./create-tenant.sh --yes    (منشأة «main» ومدير «admin» وكلمة مرور مولَّدة)
# install.sh يستدعيه في أول تثبيت. ويُستعمل لاحقاً لإضافة منشأة أخرى، أو مدير لمنشأة بلا مستخدمين.
# الدخول بعدها: رمز المنشأة + اسم المستخدم أو الجوال + كلمة المرور (رمز المنشأة لا يُطلب ما دامت في التثبيت منشأة واحدة).
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
yes=""; [ "${1:-}" = "--yes" ] && yes=1

name="المنشأة"; slug="main"; user="admin"; phone=""; pass=""
if [ -z "$yes" ]; then
  read -r -p "اسم المنشأة [$name]: " v; name="${v:-$name}"
  while :; do
    read -r -p "رمز المنشأة للدخول (حروف إنجليزية صغيرة وأرقام وشرطة) [$slug]: " v
    v="$(printf '%s' "${v:-$slug}" | tr '[:upper:]' '[:lower:]')"
    [[ "$v" =~ ^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$ ]] && { slug="$v"; break; }
    echo "رمز غير صالح. أمثلة: main أو al-noor"
  done
  read -r -p "اسم دخول المدير [$user]: " v; user="${v:-$user}"
  read -r -p "جوال المدير للدخول به (اختياري، 05XXXXXXXX): " phone
  while :; do
    read -rs -p "كلمة مرور المدير (10 أحرف فأكثر، اتركها فارغة لتوليد واحدة): " p1; echo
    [ -z "$p1" ] && break
    read -rs -p "أعد كتابتها: " p2; echo
    [ "$p1" = "$p2" ] || { echo "غير متطابقتين، أعد المحاولة"; continue; }
    [ "${#p1}" -ge 10 ] || { echo "10 أحرف فأكثر"; continue; }
    pass="$p1"; break
  done
fi
generated=""
if [ -z "$pass" ]; then pass="$(openssl rand -hex 8)"; generated=1; fi

dbpw="$(env_get DB_PASSWORD)"
[ -n "$dbpw" ] || die "DB_PASSWORD غير موجود في .env. شغّل ./install.sh أولاً"
args=(--slug "$slug" --name "$name" --admin "$user")
[ -n "$phone" ] && args+=(--phone "$phone")
# بدور الإدارة elevator (التطبيق نفسه بدور التشغيل لا يُنشئ منشآت). الرابط يمرّ عبر البيئة لا سطر الأوامر،
# وكلمة المرور عبر الإدخال القياسي: لا يظهر أيهما في قائمة العمليات
export ADMIN_DATABASE_URL="postgres://elevator:${dbpw}@db:5432/elevator"
out="$(printf '%s\n' "$pass" | compose exec -T -e ADMIN_DATABASE_URL app npx tsx scripts/create-tenant.ts "${args[@]}")" \
  || die "تعذّر إنشاء المنشأة (الرسالة أعلاه)"
unset ADMIN_DATABASE_URL
log "$out"

echo
echo "  ┌────────────────────────────────────────────────────────"
echo "  │ بيانات الدخول إلى النظام: احفظها الآن في مكان آمن"
echo "  │ رمز المنشأة: $slug"
echo "  │ المستخدم: $user${phone:+   (أو الجوال: $phone)}"
echo "  │ كلمة المرور: $pass"
[ -n "$generated" ] && echo "  │ (مولَّدة تلقائياً ولا تُحفظ في أي ملف. غيّرها من «حسابي» بعد الدخول)"
echo "  └────────────────────────────────────────────────────────"
echo
