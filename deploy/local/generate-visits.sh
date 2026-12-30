#!/usr/bin/env bash
# SQL routine uses Asia/Riyadh regardless of the host timezone.
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
dbpsql -d elevator -c 'select generate_monthly_visits();'
# جداول الصيانة الوقائية (ترحيل 009): تتخطى المنشآت الموقوفة بنفسها
dbpsql -d elevator -c 'select generate_pm_visits();'
# تذكيرات تجديد العقود (ترحيل 010): من حاوية التطبيق لأن الرسائل تمر بـ lib/notify.ts. تعذّرها لا يُفشل الزيارات
compose exec -T app npx tsx scripts/renewal-reminders.ts || warn "تعذّرت تذكيرات تجديد العقود (تُعاد في التشغيل التالي)"
# تصعيد البلاغات المتجاوزة لمهلتها (ترحيل 012)
compose exec -T app npx tsx scripts/ticket-escalations.ts || warn "تعذّر تصعيد البلاغات (يُعاد في التشغيل التالي)"
