import { db } from "./db";
import { loadSettings, saveDraft } from "./documents";
import { todayRiyadh } from "./dates";
import { HttpError } from "./errors";
import { getPmVisit } from "./pm";
import { documentInputSchema } from "./schemas";
import { QUOTE_DEFAULTS } from "./templates";

/**
 * مسودة عرض سعر من البنود التي بها خلل في زيارة مكتملة: بند لكل خلل بملاحظته ومصعده، بلا أسعار (تُكمَّل في المسودة).
 * عرض واحد لكل زيارة: الضغط المكرر يعيد العرض نفسه. حذف المسودة يفك الربط فيمكن إنشاء غيرها.
 */
export async function createPmQuote(visitId: string, userId: string): Promise<{ id: string; existing: boolean }> {
  const v = await getPmVisit(visitId);
  if (!v) throw new HttpError(404, "الزيارة غير موجودة");
  if (v.status !== "completed") throw new HttpError(409, "أنهِ الزيارة أولاً قبل إنشاء عرض السعر");
  if (v.quote) return { id: v.quote.docId, existing: true };
  const failed = v.items.filter((i) => i.result === "fail");
  if (!failed.length) throw new HttpError(400, "لا توجد بنود بها خلل في هذه الزيارة");
  const t = (await db.query(
    `select s.contract_root_id, b.id as building_id, d.project_location, cl.id, cl.name, cl.vat_number, cl.address, cl.contact_person, cl.phone, cl.email
       from pm_schedules s left join elevators e on e.id = s.elevator_id left join buildings b on b.id = coalesce(s.building_id, e.building_id)
       left join lateral (select client_id, project_location from documents where root_id = s.contract_root_id order by (status = 'confirmed') desc, revision desc limit 1) d on true
       join clients cl on cl.id = coalesce(d.client_id, b.client_id) where s.id = $1`, [v.scheduleId])).rows[0];
  if (!t) throw new HttpError(404, "عميل الزيارة غير موجود");
  const input = documentInputSchema.parse({
    docType: "quote", title: QUOTE_DEFAULTS.title, issueDate: todayRiyadh(), validUntil: "", vatRate: (await loadSettings()).vatRate,
    projectLocation: t.contract_root_id ? t.project_location ?? "" : v.siteName,
    client: { id: t.id, name: t.name, vatNumber: t.vat_number ?? "", address: t.address ?? "", contactPerson: t.contact_person ?? "", phone: t.phone ?? "", email: t.email ?? "" },
    meta: { notes: QUOTE_DEFAULTS.notes, ...(t.building_id ? { buildingId: t.building_id, site: v.siteName } : {}) },
    items: failed.map((i) => ({ description: `${i.elevatorLabel}: ${i.label} — ${i.note}`, unit: QUOTE_DEFAULTS.unit, quantity: 1, unitPrice: 0 })),
    clauses: [],
    quoteTracking: { status: "prepared", note: "", contractRootId: t.contract_root_id ?? "" },
  });
  try {
    return { id: await saveDraft(input, userId, { pmVisitId: visitId }), existing: false };
  } catch (e) {
    // ضغطتان متزامنتان: الثانية تنتظر قفل الزيارة ثم تجد عرض الأولى
    const quote = e instanceof HttpError && e.status === 409 ? (await getPmVisit(visitId))?.quote : null;
    if (quote) return { id: quote.docId, existing: true };
    throw e;
  }
}
