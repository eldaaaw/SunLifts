import { randomUUID } from "crypto";
import { db, withTx, type Queryable } from "./db";
import { allocateSerial, revisionSerial } from "./serial";
import { reconcileContractElevators } from "./assets";
import { PHONE_KEY_SQL, phoneKey } from "./phone";
import { computeTotals, contractTotals } from "./totals";
import type { Clause, DocumentInput } from "./schemas";
import type { DocumentData, Settings } from "./types";
import { agreementDayLabel, toDateStr, todayRiyadh } from "./dates";
import { contractEnd } from "./clause-text";
import { requireCompanyIdentity } from "./company";

type Q = Queryable; // يقبل db أو client داخل معاملة

export { HttpError } from "./errors";
import { HttpError } from "./errors";
import { LIVE_RENEWAL } from "./renewals";
import { copySchedulesToRenewal } from "./pm-renewal";
import { upsertCommission } from "./agents";
import { getTracking, upsertTracking } from "./tracking";
import { getQuoteTracking, upsertQuoteTracking } from "./quote-tracking";

/* ------------------------------------------------------------------ */
/* قراءة وثيقة كاملة بالشكل الذي تحتاجه المعاينة والـ PDF              */
/* ------------------------------------------------------------------ */
export async function loadSettings(q: Q = db): Promise<Settings> {
  const { rows } = await q.query(`select * from company_settings where id = 1`);
  const s = rows[0];
  return {
    companyName: s.company_name,
    taxLegalName: s.tax_legal_name ?? s.company_name,
    vatNumber: s.vat_number ?? "",
    crNumber: s.cr_number ?? "",
    address: s.address ?? "",
    postalCode: s.postal_code ?? "",
    hqText: s.hq_text ?? "",
    phone: s.phone ?? "",
    email: s.email ?? "",
    letterheadUrl: s.letterhead_url,
    signatureUrl: s.signature_url,
    stampUrl: s.stamp_url,
    signerName: s.signer_name ?? "",
    signerTitle: s.signer_title ?? "",
    signerPhone: s.signer_phone ?? "",
    techManagerName: s.tech_manager_name ?? "",
    techSignatureUrl: s.tech_signature_url ?? null,
    vatRate: Number(s.vat_rate),
    bankBeneficiary: s.bank_beneficiary ?? "",
    bankName: s.bank_name ?? "",
    bankIban: s.bank_iban ?? "",
  };
}

const dateOnly = toDateStr;

// أساس واحد فقط في النموذج: النسبة أو المبلغ الثابت
const commissionOf = (r: { agent_id: string; percent: string | null; fixed_amount: string | null }) =>
  r.fixed_amount != null ? { agentId: r.agent_id, fixedAmount: Number(r.fixed_amount) } : { agentId: r.agent_id, percent: Number(r.percent) };

export async function loadDocument(id: string, q: Q = db): Promise<DocumentData | null> {
  const { rows } = await q.query(
    `select d.*, c.name c_name, c.vat_number c_vat, c.address c_addr,
            c.contact_person c_contact, c.phone c_phone, c.email c_email
       from documents d join clients c on c.id = d.client_id
      where d.id = $1`,
    [id]
  );
  const d = rows[0];
  if (!d) return null;

  const [items, clauses, settings, commission, tracking, quoteTracking] = await Promise.all([
    q.query(`select * from document_items   where document_id = $1 order by position`, [id]),
    q.query(`select * from document_clauses where document_id = $1 order by position`, [id]),
    loadSettings(q),
    q.query(`select agent_id, percent, fixed_amount from commissions where root_id = $1`, [d.root_id]),
    getTracking(d.root_id, q),
    getQuoteTracking(d.root_id, q),
  ]);

  return {
    id: d.id,
    docType: d.doc_type,
    status: d.status,
    serialNumber: d.serial_number,
    revision: d.revision,
    title: d.title,
    projectLocation: d.project_location ?? "",
    legacyContractNumber: d.legacy_contract_number ?? "",
    internalName: d.internal_name ?? "",
    issueDate: dateOnly(d.issue_date),
    validUntil: dateOnly(d.valid_until),
    vatRate: Number(d.vat_rate),
    meta: d.meta ?? {},
    client: {
      id: d.client_id, name: d.c_name, vatNumber: d.c_vat ?? "", address: d.c_addr ?? "",
      contactPerson: d.c_contact ?? "", phone: d.c_phone ?? "", email: d.c_email ?? "",
    },
    items: items.rows.map((r) => ({
      description: r.description, unit: r.unit, quantity: Number(r.quantity), unitPrice: Number(r.unit_price),
      ...(r.unit_cost == null ? {} : { unitCost: Number(r.unit_cost) }), ...(r.catalog_item_id ? { catalogItemId: r.catalog_item_id } : {}),
      ...(r.section ? { section: r.section } : {}),
    })),
    commission: commission.rows[0] ? commissionOf(commission.rows[0]) : { agentId: "" },
    tracking: d.doc_type === "contract" && tracking
      ? { state: tracking.state, paymentNote: tracking.paymentNote, periodicVisits: tracking.periodicVisits, installmentsTotal: tracking.installmentsTotal } : undefined,
    quoteTracking: d.doc_type === "quote" ? { status: quoteTracking.status, note: quoteTracking.note, contractRootId: quoteTracking.contractRootId } : undefined,
    clauses: clauses.rows.map((r): Clause => ({ kind: r.kind, body: r.body, rows: r.data?.rows, groups: r.data?.groups })),
    settings,
  };
}

/* ------------------------------------------------------------------ */
/* حفظ مسودة (إنشاء أو تحديث). الأرقام تُحسب هنا لا من الواجهة.        */
/* ------------------------------------------------------------------ */
/** link.pmVisitId: عرض من بنود زيارة صيانة وقائية بها خلل (lib/pm-quote.ts): تُقفل الزيارة وتُربط بالعرض في المعاملة نفسها */
export async function saveDraft(input: DocumentInput, userId?: string, link: { pmVisitId?: string; pmScheduleIds?: string[]; ticketUsageIds?: string[] } = {}): Promise<string> {
  return withTx(async (c) => {
    if (link.pmVisitId) {
      const v = (await c.query(`select status, quote_root_id from pm_visits where id = $1 for update`, [link.pmVisitId])).rows[0];
      if (!v || v.status !== 'completed') throw new HttpError(409, 'أنهِ الزيارة أولاً قبل إنشاء عرض السعر');
      if (v.quote_root_id) throw new HttpError(409, 'صدر عرض سعر لهذه الزيارة بالفعل');
    }
    // Lock the source visit before creating a quote: double submission cannot create two drafts.
    let visitRoot: string | undefined;
    if (input.fromVisit) {
      const v = (await c.query('select * from monthly_visits where id=$1 for update', [input.fromVisit])).rows[0];
      if (!v || v.status !== 'completed_notes' || input.docType !== 'quote') throw new HttpError(400, 'الزيارة لا تتطلب عرض سعر');
      const existingRoot = input.id ? (await c.query('select root_id from documents where id=$1', [input.id])).rows[0]?.root_id : null;
      if (v.quote_root_id && v.quote_root_id !== existingRoot) throw new HttpError(409, 'يوجد عرض سعر مرتبط بهذه الزيارة بالفعل؛ افتحه من صفحة الزيارات');
      const source = (await c.query("select client_id from documents where root_id=$1 and status='confirmed' order by revision desc limit 1", [v.contract_root_id])).rows[0];
      if (!source || input.client.id !== source.client_id) throw new HttpError(400, 'يجب أن يكون عميل العرض هو عميل عقد الزيارة');
      visitRoot = v.contract_root_id;
    }
    // عرض سعر من بلاغ: يُقفل البلاغ (لا عرضان له بحفظ مزدوج)، وعميل العرض هو عميل البلاغ
    if (input.fromTicket) {
      const t = (await c.query('select client_id, quote_root_id from tickets where id=$1 for update', [input.fromTicket])).rows[0];
      if (!t || input.docType !== 'quote') throw new HttpError(400, 'البلاغ غير موجود');
      const existingRoot = input.id ? (await c.query('select root_id from documents where id=$1', [input.id])).rows[0]?.root_id : null;
      if (t.quote_root_id && t.quote_root_id !== existingRoot) throw new HttpError(409, 'صدر عرض سعر لهذا البلاغ بالفعل؛ افتحه من البلاغ');
      if (t.client_id && input.client.id && input.client.id !== t.client_id) throw new HttpError(400, 'يجب أن يكون عميل العرض هو عميل البلاغ');
    }
    // 1) العميل: المختار، أو المسجل بجوال الطرف الثاني نفسه، أو جديد
    let clientId = input.client.id;
    const cl = input.client;
    // لم يُختر عميل: جوال مطابق لعميل مسجل يربط الوثيقة به ولا يُنشئ مكرراً (أقدمهم إن تكرر الرقم).
    // بياناته المحفوظة تبقى كما هي، وتُكمَّل الحقول الفارغة فقط مما أُدخل
    let matched = false;
    const key = clientId ? "" : phoneKey(cl.phone);
    if (key) {
      const m = (await c.query(`select id from clients where ${PHONE_KEY_SQL("phone")} = $1 order by created_at, id limit 1 for update`, [key])).rows[0];
      if (m) { clientId = m.id as string; matched = true; }
    }
    // العميل المحظور: لا وثيقة جديدة له (تعديل مسودة قائمة مسموح لإكمال ما بدأ قبل الحظر)
    if (clientId && !input.id) {
      const b = (await c.query('select blacklisted_at from clients where id=$1', [clientId])).rows[0];
      if (b?.blacklisted_at) throw new HttpError(409, 'هذا العميل في القائمة السوداء، فلا تُنشأ له وثائق جديدة. يرفع المدير الحظر من ملف العميل.');
    }
    if (matched) {
      await c.query(
        `update clients set vat_number = coalesce(nullif(vat_number, ''), nullif($2, '')), address = coalesce(nullif(address, ''), nullif($3, '')),
                contact_person = coalesce(nullif(contact_person, ''), nullif($4, '')), email = coalesce(nullif(email, ''), nullif($5, '')), updated_at = now()
          where id = $1`,
        [clientId, cl.vatNumber ?? "", cl.address ?? "", cl.contactPerson ?? "", cl.email ?? ""]
      );
    } else if (clientId) {
      await c.query(
        `update clients set name=$2, vat_number=$3, address=$4, contact_person=$5, phone=$6, email=$7, updated_at=now()
          where id=$1`,
        [clientId, cl.name, cl.vatNumber, cl.address, cl.contactPerson, cl.phone, cl.email]
      );
    } else {
      const r = await c.query(
        `insert into clients (name, vat_number, address, contact_person, phone, email)
         values ($1,$2,$3,$4,$5,$6) returning id`,
        [cl.name, cl.vatNumber, cl.address, cl.contactPerson, cl.phone, cl.email]
      );
      clientId = r.rows[0].id;
    }

    // 2) الإجماليات (المرجع الوحيد) — العقد: قيمة المصعد × العدد | عرض السعر: ضريبة لكل سطر
    const isContract = input.docType === "contract";
    const items = isContract ? [] : input.items;
    const clauses = isContract ? input.clauses : [];
    const t = isContract ? contractTotals(input.meta) : computeTotals(items, input.vatRate, input.meta.discount);   // subtotal المخزَّن = بعد الخصم

    // 3) الوثيقة
    let id = input.id;
    const vals = [
      input.docType, clientId, input.title, input.projectLocation ?? null, JSON.stringify(input.meta),
      input.issueDate, input.validUntil || null, input.vatRate, t.subtotal, t.vatAmount, t.total,
      (isContract && input.legacyContractNumber) || null, (isContract && input.internalName) || null,
    ];
    if (id) {
      // لو الوثيقة مؤكدة سيرفض الـ Trigger التحديث => خطأ واضح
      await c.query(
        `update documents set doc_type=$2, client_id=$3, title=$4, project_location=$5, meta=$6::jsonb,
                issue_date=$7, valid_until=$8, vat_rate=$9, subtotal=$10, vat_amount=$11, total=$12, legacy_contract_number=$13, internal_name=$14, updated_at=now()
          where id=$1`,
        [id, ...vals]
      );
      await c.query(`delete from document_items   where document_id=$1`, [id]);
      await c.query(`delete from document_clauses where document_id=$1`, [id]);
    } else {
      // الوثيقة الجديدة تبدأ سلسلة مراجعات جديدة: root_id = id
      id = randomUUID();
      await c.query(
        `insert into documents (id, root_id, doc_type, client_id, title, project_location, meta, issue_date, valid_until,
                                vat_rate, subtotal, vat_amount, total, legacy_contract_number, internal_name, created_by)
         values ($1,$1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [id, ...vals, userId ?? null]
      );
    }

    // 4) البنود (نعيد كتابتها كاملة مع الحفاظ على الترتيب position)
    for (const [i, it] of items.entries()) {
      await c.query(
        `insert into document_items (document_id, position, description, unit, quantity, unit_price, unit_cost, catalog_item_id, section)
         values ($1,$2,$3,$4,$5,$6,$7,(select id from catalog_items where id = $8::uuid),$9)`,
        [id, i + 1, it.description, it.unit, it.quantity, it.unitPrice, it.unitCost ?? null, it.catalogItemId ?? null, it.section ?? null]
      );
    }
    for (const [i, cl2] of clauses.entries()) {
      const data = cl2.kind === "specs" ? { rows: cl2.rows ?? [] } : cl2.kind === "checklist" ? { groups: cl2.groups ?? [] } : {};
      await c.query(
        `insert into document_clauses (document_id, position, kind, body, data) values ($1,$2,$3,$4,$5::jsonb)`,
        [id, i + 1, cl2.kind, cl2.body, JSON.stringify(data)]
      );
    }
    // 5) المندوب والعمولة (للعقود): تتبع سلسلة العقد root_id فتبقى عبر المراجعات
    const rootId = (await c.query(`select root_id from documents where id = $1`, [id])).rows[0].root_id as string;
    if (isContract) {
      await upsertCommission(c, rootId, input.commission?.agentId || undefined, { percent: input.commission?.percent, fixedAmount: input.commission?.fixedAmount });
      if (input.tracking) await upsertTracking(c, rootId, input.tracking);
    } else if (input.quoteTracking || visitRoot) {
      const qt = input.quoteTracking;
      await upsertQuoteTracking(c, rootId, { status: qt?.status, note: qt?.note, contractRootId: visitRoot ?? qt?.contractRootId ?? undefined });
    }
    if (input.fromTicket) await c.query('update tickets set quote_root_id=$2, updated_at=now() where id=$1 and quote_root_id is distinct from $2::uuid', [input.fromTicket, rootId]);
    // عرض من قطع غيار البلاغ (lib/parts-quote.ts): تُعلَّم في المعاملة نفسها. تغيّرت منذ قُرئت (أُلغي حجزها) => لا عرض ببنود قديمة
    if (link.ticketUsageIds) {
      const n = (await c.query(`update ticket_part_usages set quoted_root_id = $2 where id = any($1::uuid[]) and ticket_id = $3 and status in ('reserved', 'consumed') and quoted_root_id is null`, [link.ticketUsageIds, rootId, input.fromTicket])).rowCount;
      if (n !== link.ticketUsageIds.length) throw new HttpError(409, 'تغيّرت قطع البلاغ أثناء إنشاء العرض. أعد المحاولة.');
    }
    // تجديد عقد: يُسجَّل على صف أصل المسودة الجديدة (فيبقى عبر مراجعاتها)، وتُنقل إليه المصاعد المشمولة بالعقد السابق
    if (input.renewalOf && !input.id && isContract) {
      // قفل العقد السابق: طلبا تجديد متزامنان يُنشئان مسودة واحدة، والثاني يُرفض هنا
      const prev = (await c.query(`select contract_end_on(meta, issue_date) as end_on from documents where id = $1 and doc_type = 'contract' and root_id = id for update`, [input.renewalOf])).rows[0];
      if (!prev) throw new HttpError(400, 'العقد المراد تجديده غير موجود');
      if ((await c.query(LIVE_RENEWAL("$1::uuid"), [input.renewalOf])).rowCount) throw new HttpError(409, 'لهذا العقد تجديد قائم. افتحه بدل إنشاء آخر.');
      await c.query(`update documents set renewal_of_contract_id = $2 where id = $1`, [rootId, input.renewalOf]);
      await c.query(`insert into contract_elevators_link (contract_root_id, elevator_id) select $1, elevator_id from contract_elevators_link where contract_root_id = $2 on conflict do nothing`, [rootId, input.renewalOf]);
      await c.query(`insert into contract_locations (contract_root_id, map_url, updated_by) select $1, map_url, updated_by from contract_locations where contract_root_id = $2 on conflict do nothing`, [rootId, input.renewalOf]);
      const end = (await c.query(`select contract_end_on(meta, issue_date) as end_on from documents where root_id = $1 and status = 'confirmed' order by revision desc limit 1`, [input.renewalOf])).rows[0]?.end_on ?? prev.end_on;
      const event = (kind: string, note = "") => c.query(`insert into contract_renewal_events (contract_root_id, end_date, kind, renewal_root_id, note, created_by) values ($1, $2, $3, $4, $5, $6)`,
        [input.renewalOf, end, kind, rootId, note, userId ?? null]);
      await event("draft_created");
      if (link.pmScheduleIds?.length) {
        const n = await copySchedulesToRenewal(c, input.renewalOf, rootId, link.pmScheduleIds, userId);
        await event("pm_rebound", `نُقلت جداول الصيانة الوقائية: ${n}`);
      }
    }
    if (link.pmVisitId) await c.query(`update pm_visits set quote_root_id = $2, updated_at = now() where id = $1`, [link.pmVisitId, rootId]);
    if (input.fromVisit) {
      await c.query("select set_config('app.visit_user',$1,true)", [userId ?? '']);
      await c.query('update monthly_visits set quote_root_id=$2,version=version+1,updated_at=now() where id=$1 and quote_root_id is distinct from $2::uuid', [input.fromVisit,rootId]);
    }
    return id!;
  });
}

/* ------------------------------------------------------------------ */
/* تأكيد واعتماد: منح الرقم + القفل — كله في معاملة واحدة               */
/* ------------------------------------------------------------------ */
export async function confirmDocument(id: string): Promise<{ id: string; serialNumber: string }> {
  const result = await withTx(async (c) => {
    const { rows } = await c.query(`select * from documents where id=$1 for update`, [id]);
    const doc = rows[0];
    if (!doc) throw new HttpError(404, "الوثيقة غير موجودة");
    if (doc.status !== "draft") throw new HttpError(409, "الوثيقة مؤكدة مسبقاً");
    // الوثيقة المعتمدة تصدر باسم المنشأة: لا اعتماد قبل اكتمال هويتها (الاسم والاسم النظامي والسجل والرقم الضريبي)
    await requireCompanyIdentity(c, Number(doc.vat_rate ?? 0));

    let base: string, year: number, seq: number;

    if (doc.parent_id) {
      // مراجعة: نحتفظ بنفس الرقم الأساسي ونضيف -R{n}، ونحوّل الأصل إلى superseded
      const p = (await c.query(`select * from documents where id=$1 for update`, [doc.parent_id])).rows[0];
      base = p.serial_base; year = p.serial_year; seq = p.serial_seq;
      await c.query(`update documents set status='superseded', superseded_at=now(), updated_at=now() where id=$1`, [p.id]);
    } else {
      ({ base, year, seq } = await allocateSerial(c, doc.doc_type));
    }

    const serial = revisionSerial(base, doc.revision);
    await c.query(
      `update documents set status='confirmed', serial_base=$2, serial_number=$3, serial_year=$4, serial_seq=$5,
              confirmed_at=now(), updated_at=now() where id=$1`,
      [id, base, serial, year, seq]
    );
    // مصاعد العقد المرتبطة = عدده المكتوب (lib/assets.ts): تُسجَّل وتُكمَّل تلقائياً، وما يحتاج اختياراً يرفض الاعتماد برسالة (409)
    if (doc.doc_type === "contract") await reconcileContractElevators(doc.root_id, c, "strict");
    return { id, serialNumber: serial };
  });
  await db.query('select generate_monthly_visits()');
  return result;
}

/* ------------------------------------------------------------------ */
/* "نسخة قابلة للتعديل": مراجعة جديدة (مسودة) من وثيقة مؤكدة           */
/* الأصل يبقى في الأرشيف كما هو إلى أن تُعتمد المراجعة.                 */
/* ------------------------------------------------------------------ */
export async function createRevision(id: string, note?: string): Promise<string> {
  return withTx(async (c) => {
    const src = (await c.query(`select * from documents where id=$1 for update`, [id])).rows[0];
    if (!src) throw new HttpError(404, "الوثيقة غير موجودة");
    if (src.status === "draft") return src.id;                    // أصلاً قابلة للتعديل
    if (src.status === "superseded") throw new HttpError(409, "هذه نسخة قديمة؛ عدّل أحدث مراجعة");

    // لا ننشئ مسودة مراجعة ثانية إن وُجدت واحدة
    const existing = await c.query(`select id from documents where parent_id=$1 and status='draft'`, [id]);
    if (existing.rows[0]) return existing.rows[0].id;

    const r = await c.query(
      `insert into documents (doc_type, client_id, title, project_location, meta, issue_date, valid_until,
                              currency, vat_rate, subtotal, vat_amount, total, revision, parent_id, root_id,
                              revision_note, legacy_contract_number, internal_name, created_by)
       select doc_type, client_id, title, project_location, meta, (now() at time zone 'Asia/Riyadh')::date, valid_until,
              currency, vat_rate, subtotal, vat_amount, total, revision + 1, id, root_id, $2::text, legacy_contract_number, internal_name, created_by
         from documents where id=$1 returning id`,
      [id, note?.trim() || null]
    );
    const newId = r.rows[0].id as string;
    await c.query(
      `insert into document_items (document_id, position, description, unit, quantity, unit_price, unit_cost, catalog_item_id, section)
       select $2, position, description, unit, quantity, unit_price, unit_cost, catalog_item_id, section from document_items where document_id=$1`,
      [id, newId]
    );
    await c.query(
      `insert into document_clauses (document_id, position, kind, body, data)
       select $2, position, kind, body, data from document_clauses where document_id=$1`,
      [id, newId]
    );
    return newId;
  });
}

/* ------------------------------------------------------------------ */
/* حذف مسودة (لم تُعتمد قط). الوثائق المعتمدة والقديمة لا تُحذف أبداً.  */
/*  - مسودة جديدة: تُحذف معها بياناتها التابعة (عمولة/حالة) تلقائياً.    */
/*  - مسودة مراجعة: تُحذف هي فقط، ويبقى الأصل المعتمد كما هو.            */
/* ------------------------------------------------------------------ */
export async function deleteDraft(id: string): Promise<{ docType: "contract" | "quote"; parentId: string | null }> {
  return withTx(async (c) => {
    const d = (await c.query(`select status, doc_type, parent_id from documents where id=$1 for update`, [id])).rows[0];
    if (!d) throw new HttpError(404, "الوثيقة غير موجودة");
    if (d.status !== "draft") throw new HttpError(409, "لا يمكن حذف وثيقة معتمدة. الحذف للمسودات فقط.");
    await c.query(`delete from documents where id=$1`, [id]);
    return { docType: d.doc_type, parentId: d.parent_id ?? null };
  });
}

/* ------------------------------------------------------------------ */
/* تجديد عقد: مسودة عقد جديد للموقع نفسه، مدته تبدأ بعد نهاية السابق.    */
/*  - تُنسخ المواصفات والسعر والبنود والعميل والموقع والمندوب والمصاعد.   */
/*  - تجديد قائم واحد لكل عقد: إن وُجد يُعاد نفسه (الملغى لا يُحسب).      */
/*  - pmScheduleIds: جداول الصيانة الوقائية التي تُنسخ للعقد الجديد.       */
/* ------------------------------------------------------------------ */
export async function renewContract(id: string, userId?: string, opts: { pmScheduleIds?: string[] } = {}): Promise<{ id: string; existing: boolean }> {
  const src = await loadDocument(id);
  if (!src || src.docType !== "contract") throw new HttpError(404, "العقد غير موجود");
  if (src.status !== "confirmed") throw new HttpError(409, "يُجدَّد العقد المعتمد فقط (افتح النسخة الحالية)");
  const rootId = (await db.query(`select root_id from documents where id = $1`, [id])).rows[0].root_id as string;
  const live = async () => (await db.query(LIVE_RENEWAL("$1::uuid"), [rootId])).rows[0]?.doc_id as string | undefined;
  const prior = await live();
  if (prior) return { id: prior, existing: true };
  const today = todayRiyadh();
  const meta = structuredClone(src.meta ?? {}) as DocumentInput["meta"];
  const end = meta.endDate && /^\d{4}-\d{2}-\d{2}$/.test(meta.endDate) ? meta.endDate : today;
  const next = new Date(`${end}T12:00:00Z`); next.setUTCDate(next.getUTCDate() + 1);
  const start = next.toISOString().slice(0, 10) > today ? next.toISOString().slice(0, 10) : today;
  meta.agreementDay = agreementDayLabel(today);
  meta.startDate = start;
  meta.endDate = contractEnd(start);
  const input: DocumentInput = {
    docType: "contract", title: src.title, projectLocation: src.projectLocation, issueDate: today, validUntil: "", vatRate: src.vatRate,
    client: { id: src.client.id, name: src.client.name, vatNumber: src.client.vatNumber, address: src.client.address, contactPerson: src.client.contactPerson, phone: src.client.phone, email: src.client.email },
    meta, items: [], clauses: src.clauses,
    commission: src.commission?.agentId ? src.commission : { agentId: "" },
    tracking: { state: "active", paymentNote: "", periodicVisits: src.tracking?.periodicVisits ?? true },
    renewalOf: rootId,
  };
  try { return { id: await saveDraft(input, userId, { pmScheduleIds: opts.pmScheduleIds }), existing: false }; }
  catch (e) {
    // سبقنا طلب متزامن: نفتح مسودته
    const other = e instanceof HttpError && e.status === 409 ? await live() : undefined;
    if (other) return { id: other, existing: true };
    throw e;
  }
}

/** سلسلة التجديد: العقد الذي جدّده هذا العقد، والعقد الذي جُدِّد به (النسخة الحالية لكل منهما) */
export async function renewalLinks(rootId: string): Promise<{ renews: { docId: string; serial: string | null } | null; renewedBy: { docId: string; serial: string | null; draft: boolean } | null }> {
  const cur = (root: string) => `(select x.id from documents x where x.root_id = ${root} order by (x.status = 'confirmed') desc, x.revision desc limit 1)`;
  const { rows } = await db.query(
    `select (select ${cur("r.renewal_of_contract_id")} from documents r where r.id = $1) as renews_doc,
            (select lr.id from (${LIVE_RENEWAL("$1::uuid")}) lr) as renewed_root`, [rootId]);
  const r = rows[0];
  const doc = async (docId: string | null) => docId ? (await db.query(`select id, serial_number, status from documents where id = $1`, [docId])).rows[0] : null;
  const a = await doc(r?.renews_doc ?? null);
  const bRoot = r?.renewed_root ? (await db.query(`select ${cur("$1::uuid")} as id`, [r.renewed_root])).rows[0].id : null;
  const b = await doc(bRoot);
  return {
    renews: a ? { docId: a.id, serial: a.serial_number } : null,
    renewedBy: b ? { docId: b.id, serial: b.serial_number, draft: b.status === "draft" } : null,
  };
}

/* ------------------------------------------------------------------ */
/* نسخ وثيقة كوثيقة جديدة (مسودة): لمبنى أو عميل آخر دون إعادة الإدخال.  */
/*  - تُنسخ المواصفات والسعر والبنود والعميل. التواريخ تبدأ من اليوم.      */
/*  - يُفرَّغ ما يخص مبنى بعينه: الموقع واسم المبنى وتصريح الحج.            */
/*  - لا يُنسخ المندوب والعمولة ولا حالة السداد ولا حالة العرض ولا الرقم.   */
/* ------------------------------------------------------------------ */
export async function duplicateDocument(id: string, userId?: string): Promise<string> {
  const src = await loadDocument(id);
  if (!src) throw new HttpError(404, "الوثيقة غير موجودة");
  const today = todayRiyadh();
  const isContract = src.docType === "contract";
  const meta = structuredClone(src.meta ?? {}) as DocumentInput["meta"];
  if (isContract) {
    meta.agreementDay = agreementDayLabel(today);
    meta.startDate = today;
    meta.endDate = contractEnd(today);
    if (meta.attachments) { meta.attachments.buildingName = ""; meta.attachments.hajjPermit = ""; }
  }
  const input: DocumentInput = {
    docType: src.docType,
    title: src.title,
    projectLocation: isContract ? "" : src.projectLocation,
    issueDate: today,
    validUntil: "",
    vatRate: src.vatRate,
    client: { id: src.client.id, name: src.client.name, vatNumber: src.client.vatNumber, address: src.client.address, contactPerson: src.client.contactPerson, phone: src.client.phone, email: src.client.email },
    meta,
    items: isContract ? [] : src.items.map((i) => ({ description: i.description, unit: i.unit, quantity: i.quantity, unitPrice: i.unitPrice, ...(i.unitCost == null ? {} : { unitCost: i.unitCost }), ...(i.catalogItemId ? { catalogItemId: i.catalogItemId } : {}), ...(i.section ? { section: i.section } : {}) })),
    clauses: isContract ? src.clauses : [],
    commission: { agentId: "" },
    ...(isContract ? { tracking: { state: "active" as const, paymentNote: "" } } : { quoteTracking: { status: "prepared" as const, note: "" } }),
  };
  return saveDraft(input, userId);
}
