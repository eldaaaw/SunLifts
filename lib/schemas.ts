import { z } from "zod";

export const clientSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "اسم العميل مطلوب"),
  vatNumber: z.string().trim().optional(),
  address: z.string().trim().optional(),
  contactPerson: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  email: z.string().trim().optional(),
});

/** صنف في جدول عرض السعر */
export const itemSchema = z.object({
  description: z.string().trim().min(1, "اسم الصنف مطلوب"),
  unit: z.string().trim().min(1, "الوحدة مطلوبة"),
  quantity: z.number({ invalid_type_error: "الكمية مطلوبة" }).positive("الكمية يجب أن تكون أكبر من صفر"),
  unitPrice: z.number({ invalid_type_error: "السعر مطلوب" }).min(0),               // سعر البيع للعميل
  unitCost: z.number().min(0, "التكلفة لا تكون سالبة").optional(),                // سعر الشراء/التكلفة (داخلي، اختياري)
  catalogItemId: z.string().uuid().optional(),                                     // بند المكتبة الذي جاء منه السطر (للتتبع)
  // المرحلة (من «إدراج تركيبة جاهزة»): الأصناف المتتالية بالاسم نفسه تُرسم تحت عنوان واحد (lib/quote-sections.ts)
  section: z.string().trim().max(120, "اسم المرحلة 120 حرفاً كحد أقصى").optional().transform((v) => v || undefined),
});

/**
 * بند في العقد (فقرة مرقّمة). النص يدعم متغيرات {{name}} (انظر lib/contract-vars.ts).
 *  - text      : فقرة عادية
 *  - specs     : فقرة + قائمة "الوصف : القيمة" (مواصفات المصاعد)
 *  - checklist : فقرة + مجموعات فحص مرقّمة (بند الصيانة الشهرية)
 */
export const clauseSchema = z
  .object({
    kind: z.enum(["text", "specs", "checklist"]),
    body: z.string().trim(),
    rows: z.array(z.object({ label: z.string().trim(), value: z.string().trim() })).optional(),
    groups: z.array(z.object({ title: z.string().trim(), items: z.array(z.string().trim()) })).optional(),
  })
  .refine((c) => c.body.length > 0, { message: "نص البند مطلوب", path: ["body"] });

/** مرفقات العقد (مشهد والتزام / شهادة إنزال / تقرير فني): تُخزَّن داخل meta فتُقفل مع العقد وتُنسخ مع المراجعات */
export const attachmentsSchema = z.object({
  commitment: z.boolean().optional(),    // مشهد والتزام
  fireCert: z.boolean().optional(),      // شهادة إنزال مصعد (الدفاع المدني)
  techReport: z.boolean().optional(),    // تقرير فني بسلامة المصاعد
  hajjPermit: z.string().trim().optional(),
  floors: z.string().trim().optional(),  // عدد الأدوار (للعقود القديمة والمعاينات؛ النموذج يكتفي بعدد الوقفات)
  activity: z.string().trim().optional(),// نشاط المنشأة
  buildingName: z.string().trim().optional(), // اسم المبنى/المنشأة (الافتراضي: اسم العميل)
  techSkip: z.array(z.number().int().min(0).max(27)).optional(), // بنود الكشف غير المعلَّمة (فهارس 0..27)
});

/** الحقول الخاصة بكل نوع (تُخزَّن في documents.meta) */
export const metaSchema = z.object({
  // — العقد —
  subtitle: z.string().trim().optional(),          // غير شامل قطع الغيار و البرمجة
  agreementDay: z.string().trim().optional(),      // "انه في يوم /"
  elevatorsCount: z.number().int().min(0).optional(),
  elevatorType: z.string().trim().optional(),
  stops: z.string().trim().optional(),
  doorType: z.string().trim().optional(),          // نوع الباب (أوبن سنتر…)
  doorSize: z.string().trim().optional(),          // حجم الباب (80 سم…)
  capacity: z.string().trim().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  pricePerElevator: z.number().min(0).optional(),
  ownerName: z.string().trim().max(200, "اسم المالك طويل جداً").optional(), // وجوده يعني أن الطرف الثاني «المستفيد» وللمالك سطر مستقل
  hasOwner: z.boolean().optional(),
  partyIsCompany: z.boolean().optional(),          // الطرف الثاني شركة (يُظهر رقم السجل التجاري)
  crNumber: z.string().trim().max(60, "رقم السجل التجاري طويل جداً").optional(), // أرقام وحروف، بلا حد أدنى أو صيغة
  // إظهار اسم المبنى (الحقل internalName) في العقد المطبوع؛ بدونه يبقى داخلياً للفريق والزيارات فقط
  showBuildingName: z.boolean().optional(),
  // رقم الترخيص السياحي للمبنى (لكل عقد/مبنى، لا للعميل: للعميل عدة مبانٍ بتراخيص مختلفة). يُطبع في العقد وشهادة الدفاع المدني إن وُجد
  tourismLicense: z.string().trim().max(60, "رقم الترخيص السياحي طويل جداً").optional(),
  // حارس المبنى (داخلي، لا يُطبع): جهة الاتصال البديلة للفني في الزيارات
  guardName: z.string().trim().max(120, "اسم الحارس طويل جداً").optional(),
  guardPhone: z.string().trim().max(30, "جوال الحارس طويل جداً").optional(),
  // رابط الموقع في خرائط Google (داخلي، لا يُطبع): يفتح من صفحة الوثيقة بدل البحث بالعنوان
  googleMapsUrl: z.string().trim().max(2000, "الرابط طويل جداً")
    .refine((v) => v === "" || /^https?:\/\/\S+$/i.test(v), "أدخل رابطاً صحيحاً من خرائط Google").optional(),
  attachments: attachmentsSchema.optional(),
  // — عرض السعر —
  notes: z.string().trim().optional(),
  // مبنى العميل الذي يخصه العرض (من «المباني والمصاعد»): المعرّف للاختيار، والنص لقطة تُطبع كما كانت عند الحفظ
  buildingId: z.string().trim().max(36).optional(),
  site: z.string().trim().max(420, "اسم الموقع طويل جداً").optional(),          // «شقق فواز الذهبي 1 - العزيزية»
  siteContract: z.string().trim().max(40).optional(),                            // رقم العقد الفعّال للمبنى (يُطبع إن وُجد)
  discount: z.number().min(0, "الخصم لا يكون سالباً").optional(),   // مبلغ يُطرح قبل الضريبة (لا نسبة)
});

export const documentInputSchema = z
  .object({
    id: z.string().uuid().optional(),
    docType: z.enum(["contract", "quote"]),
    title: z.string().trim().min(1, "عنوان الوثيقة مطلوب"),
    projectLocation: z.string().trim().optional(),  // "الكائن في" في العقد
    legacyContractNumber: z.string().trim().max(40, "رقم العقد القديم 40 حرفاً كحد أقصى").optional(),   // رقم النظام السابق (20/48)، للعقود فقط
    internalName: z.string().trim().max(255, "الاسم الداخلي 255 حرفاً كحد أقصى").optional(),   // للفريق فقط، لا يُطبع (stripInternal)
    issueDate: z.string().min(1),
    validUntil: z.string().optional(),
    vatRate: z.number().min(0).max(100),
    client: clientSchema,
    meta: metaSchema,
    // الوثيقة منشأة من معاينة موقع (يُربط بها عند الحفظ)
    fromInspection: z.string().uuid().optional(),
    fromVisit: z.string().uuid().optional(),
    fromTicket: z.string().uuid().optional(),   // عرض سعر صادر من بلاغ: يُربط به عند الحفظ
    renewalOf: z.string().uuid().optional(),    // عقد جديد يجدّد عقداً (root_id): يُسجَّل عند إنشاء المسودة
    // المندوب والعمولة (داخلي، للعقود فقط). agentId فارغ = بلا مندوب
    // fixedAmount = مبلغ ثابت بدل النسبة (أساس واحد فقط)
    commission: z.object({ agentId: z.string().optional(), percent: z.number().min(0).max(100).optional(), fixedAmount: z.number().min(0).max(1e10).optional() }).optional(),
    // حالة عرض السعر وربطه بعقد (داخلية، لعروض الأسعار فقط). contractRootId فارغ = بلا ربط
    quoteTracking: z.object({
      status: z.enum(["prepared", "sent", "approved", "executed", "rejected"]).optional(),
      // حالة الدفع لا تُرسل: محسوبة من السجل المالي (ترحيل 058)
      note: z.string().trim().max(500).optional(),
      contractRootId: z.string().optional(),
    }).optional(),
    // حالة العقد وملاحظة السداد وخطة الدفعات (داخلية، للعقود فقط). حالة السداد نفسها محسوبة من السجل المالي (ترحيل 058)
    tracking: z.object({
      paymentNote: z.string().trim().max(500).optional(),
      state: z.enum(["active", "pending", "cancelled"]).optional(),
      periodicVisits: z.boolean().optional(),       // false = عقد معاملة فقط (بلا زيارات دورية)
      installmentsTotal: z.number().int().min(0).max(120).optional(),   // خطة الدفعات (0 = بلا خطة)
    }).optional(),
    items: z.array(itemSchema),                     // عرض السعر فقط
    clauses: z.array(clauseSchema),                 // العقد فقط
  })
  .superRefine((d, ctx) => {
    const bad = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
    if (d.docType === "contract") {
      if (!d.meta.elevatorsCount || d.meta.elevatorsCount < 1) bad(["meta", "elevatorsCount"], "عدد المصاعد مطلوب");
      if (!d.meta.startDate) bad(["meta", "startDate"], "تاريخ بداية العقد مطلوب");
      if (!d.meta.endDate) bad(["meta", "endDate"], "تاريخ نهاية العقد مطلوب");
      if (d.meta.pricePerElevator == null) bad(["meta", "pricePerElevator"], "قيمة العقد للمصعد الواحد مطلوبة");
      if (d.meta.hasOwner && !d.meta.ownerName) bad(["meta", "ownerName"], "اسم المالك مطلوب عند إضافة مالك");
      if (d.meta.partyIsCompany && !d.meta.crNumber) bad(["meta", "crNumber"], "رقم السجل التجاري مطلوب عند اختيار «شركة»");
      if (d.clauses.length === 0) bad(["clauses"], "أضف بنداً واحداً على الأقل");
      if (d.commission?.agentId && d.commission.percent == null && d.commission.fixedAmount == null) {
        bad(["commission", "percent"], "العمولة مطلوبة: اكتب النسبة أو المبلغ");
      }
    } else if (d.items.length === 0) {
      bad(["items"], "أضف صنفاً واحداً على الأقل");
    } else if (d.meta.discount) {
      const gross = d.items.reduce((t, it) => t + (it.quantity || 0) * (it.unitPrice || 0), 0);
      if (d.meta.discount > gross + 0.004) bad(["meta", "discount"], "الخصم أكبر من الإجمالي");
    }
  });

export type DocumentInput = z.infer<typeof documentInputSchema>;
export type Clause = z.infer<typeof clauseSchema>;
export type Meta = z.infer<typeof metaSchema>;
export type Attachments = z.infer<typeof attachmentsSchema>;

/** عروض أسعار الموردين لبند المكتبة (POST/PATCH /api/catalog) */
export const supplierQuotes = z.array(z.object({ supplierId: z.string().uuid("اختر المورد"), price: z.number().min(0).nullable(), notes: z.string().max(300).optional() })).max(100);
