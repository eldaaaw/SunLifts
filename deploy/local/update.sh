#!/usr/bin/env bash
# تحديث النظام: ./update.sh
# يسحب الكود الجديد (إن كان المجلد مستودع git)، يأخذ نسخة احتياطية، يطبّق ترحيلات القاعدة تلقائياً،
# ثم يعيد بناء التطبيق ويشغّله. لا تحتاج لصق أي SQL يدوياً.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

if [ "${1:-}" != "--no-pull" ] && [ -d "$ROOT/.git" ]; then
  log "١) سحب آخر كود من GitHub"
  git -C "$ROOT" pull --ff-only || die "تعذّر git pull (تعديلات محلية على الملفات، أو مشكلة اتصال، أو المجلد ليس نسخة مستنسخة من GitHub). إن نسخت الملفات يدوياً شغّل: ./update.sh --no-pull"
else
  log "١) تخطّي git pull (استعمل الملفات الموجودة في $ROOT)"
fi

# أسرار التوقيع الجديدة (lib/secrets.ts): تُضاف الناقصة إلى .env فقط، ولا تُغيَّر الموجودة. تسري عند التشغيل في الخطوة ٥
ensure_signing_secrets

log "٢) نسخة احتياطية قبل التحديث"
"$HERE/backup.sh" || die "تعذّرت النسخة الاحتياطية؛ أُوقف التحديث"

log "٣) بناء التطبيق (قد يستغرق عدة دقائق)"
compose build app

log "٤) تطبيق ترحيلات القاعدة (آمنة لو أُعيدت)"
compose up -d db > /dev/null
apply_migrations elevator
set_app_role_password            # دور التشغيل elevator_app (ترحيل 003): دخوله بكلمة مروره من .env

log "٥) تشغيل النسخة الجديدة"
compose up -d
wait_app_healthy 300 || die "لم يصبح التطبيق سليماً. اقرأ: docker compose logs --tail 80 app  (للتراجع: git checkout النسخة السابقة ثم ./update.sh --no-pull)"
docker image prune -f > /dev/null 2>&1 || true
bash "$HERE/setup-cron.sh"
bash "$HERE/generate-visits.sh"
log "تم التحديث بنجاح."
