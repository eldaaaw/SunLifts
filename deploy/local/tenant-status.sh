#!/usr/bin/env bash
# إيقاف منشأة أو إعادة تفعيلها (يسري فوراً على مستخدميها وروابطها وشاشتها؛ البيانات باقية):
#   ./tenant-status.sh <رمز-المنشأة> suspend ["السبب"]
#   ./tenant-status.sh <رمز-المنشأة> activate
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
slug="${1:-}"; action="${2:-}"; reason="${3:-}"
[ -n "$slug" ] && { [ "$action" = suspend ] || [ "$action" = activate ]; } || die "الاستعمال: ./tenant-status.sh <رمز-المنشأة> suspend|activate [\"السبب\"]"
dbpw="$(env_get DB_PASSWORD)"
[ -n "$dbpw" ] || die "DB_PASSWORD غير موجود في .env"
args=(--slug "$slug" "--$action")
[ -n "$reason" ] && args+=(--reason "$reason")
# رابط الإدارة عبر البيئة لا سطر الأوامر (لا يظهر في قائمة العمليات)
export ADMIN_DATABASE_URL="postgres://elevator:${dbpw}@db:5432/elevator"
compose exec -T -e ADMIN_DATABASE_URL app npx tsx scripts/tenant-status.ts "${args[@]}" || die "تعذّر تغيير حالة المنشأة"
