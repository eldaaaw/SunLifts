// تذكيرات تجديد العقود لكل منشأة نشطة (lib/renewals.ts). داخل حاوية التطبيق كل ساعة (deploy/local/generate-visits.sh):
//   npx tsx scripts/renewal-reminders.ts
import { endPool } from "../lib/db";
import { runRenewalJob } from "../lib/renewals";

runRenewalJob()
  .then(async (rows) => {
    for (const r of rows) if (r.error) console.error(`renewal-reminders: ${r.tenantId}: ${r.error}`);
    console.log(`renewal-reminders: تذكيرات ${rows.reduce((n, r) => n + r.queued, 0)}، رسائل ${rows.reduce((n, r) => n + r.sms, 0)}، منشآت ${rows.length}`);
    await endPool();
    process.exit(rows.some((r) => r.error) ? 1 : 0);
  })
  .catch((e) => { console.error("renewal-reminders:", (e as Error).message); process.exit(1); });
