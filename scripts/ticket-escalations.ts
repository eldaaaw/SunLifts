// تصعيد البلاغات التي تجاوزت مهلتها لكل منشأة نشطة (lib/dispatch.ts). داخل حاوية التطبيق كل ساعة (deploy/local/generate-visits.sh):
//   npx tsx scripts/ticket-escalations.ts
import { endPool } from "../lib/db";
import { runEscalationJob } from "../lib/dispatch";

runEscalationJob()
  .then(async (rows) => {
    for (const r of rows) if (r.error) console.error(`ticket-escalations: ${r.tenantId}: ${r.error}`);
    console.log(`ticket-escalations: تصعيدات ${rows.reduce((n, r) => n + r.escalated, 0)}، رسائل ${rows.reduce((n, r) => n + r.sms, 0)}، منشآت ${rows.length}`);
    await endPool();
    process.exit(rows.some((r) => r.error) ? 1 : 0);
  })
  .catch((e) => { console.error("ticket-escalations:", (e as Error).message); process.exit(1); });
