#!/usr/bin/env bash
# كنس ملفات التخزين المحذوفة والرفوع المجهضة (lib/storage-gc.ts) من داخل حاوية التطبيق. يُجدول كل ساعة (setup-cron.sh).
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
compose exec -T app npx tsx scripts/storage-gc.ts
